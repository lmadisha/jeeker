import { createHash, createHmac, randomBytes } from 'node:crypto';

import { MAX_PIN_ATTEMPTS, PIN_RESEND_WAIT_SECONDS, type PhoneChannel, type SettingsPatch, type UserType } from '@jeeker/shared';

import type { AuthAdapter } from '../adapters/auth';
import type { EmailCodes } from '../email/codes';
import type { PhoneCodes } from './phone-codes';
import { CODE_WINDOW_MS } from './verification-code';
import { memorySignInAttempts, type SignInAttempts } from './sign-in-attempts';
import type { UserAccount, UserDetails, UserRepository } from './user.repository';

/**
 * Account business rules, with no HTTP in it: sign-in with its resend wait and wrong-PIN cap, then
 * roles and details. Routes check can() first. Nothing here logs a phone number, PIN or token.
 * Phone sign-in and email verification have independent providers.
 */
export class AccountService {
  constructor(
    private readonly users?: UserRepository,
    private readonly auth?: AuthAdapter,
    private readonly now: () => number = Date.now,
    private readonly emailCodes?: EmailCodes,
    private readonly attempts: SignInAttempts | null = memorySignInAttempts(),
    private readonly attemptSecret: string | Buffer = randomBytes(32),
    private readonly phoneCodes?: PhoneCodes,
  ) {}

  get signInAvailable() {
    return Boolean(this.users && this.phoneCodes && this.attempts);
  }

  get emailAvailable() {
    return Boolean(this.users && this.emailCodes && this.attempts);
  }

  private key(subject: string, window?: number | string) {
    return createHmac('sha256', this.attemptSecret).update(JSON.stringify(['sign-in-attempts', subject, window])).digest('hex');
  }

  private async sendPin<T>(
    subject: string, send: (sentAt: number) => Promise<T>, throttleKey?: string,
  ) {
    const reservation = await this.attempts!.use(this.key(subject), this.now(), async (prior, save) => {
      const now = this.now();
      const wait = waitSeconds(prior?.nextSendAt, now);
      if (wait) return { retryAfterSeconds: wait };
      save({
        nextSendAt: now + PIN_RESEND_WAIT_SECONDS * 1000,
        wrongCount: 0,
        expiresAt: now + CODE_WINDOW_MS,
      });
      return now;
    }, throttleKey);
    return typeof reservation === 'number' ? send(reservation) : reservation;
  }

  requestPin(phone: string, channel: PhoneChannel, userId?: string) {
    if (!this.phoneCodes?.available(channel)) return 'sign_in_unavailable' as const;
    const subject = `phone:${phone}`;
    return this.sendPin(subject, (sentAt) => this.phoneCodes!.send(subject, phone, sentAt, channel),
      userId && this.key(`phone-send:${userId}`));
  }

  requestEmailPin(email: string) {
    const subject = `sign-in:${email}`;
    return this.sendPin(subject, async (sentAt) => {
      await this.emailCodes!.send(subject, email, sentAt);
      return null;
    });
  }

  private async checkPin(
    attemptSubject: string, pin: string, check: (sentAt: number) => boolean | Promise<boolean>, replayKey?: string,
  ) {
    const now = this.now();
    // Keep resends and checks of the latest challenge serialized across API instances.
    return this.attempts!.use(this.key(attemptSubject), now, async (sent, saveChallenge, useRelated) => {
      if (!sent) return 'invalid_pin' as const;
      const sentAt = sent.nextSendAt - PIN_RESEND_WAIT_SECONDS * 1000;
      const checkedAt = this.now();
      if (sentAt + CODE_WINDOW_MS <= checkedAt) return 'invalid_pin' as const;
      const limited = { retryAfterSeconds: Math.max(1, waitSeconds(sent.nextSendAt, now)) };
      // A retry of the request that used this code, with its Idempotency-Key, succeeds on any instance.
      const redeemed = replayKey && this.key(attemptSubject, `redeemed:${sentAt}:${replayKey}:${pin}`);
      if (sent.expiresAt <= checkedAt) {
        return redeemed && await useRelated(redeemed, async (row) => row) ? null : limited;
      }
      const window = Math.floor(sentAt / CODE_WINDOW_MS);

      return useRelated(this.key(attemptSubject, window), async (prior, saveAttempts) => {
        if ((prior?.wrongCount ?? 0) >= MAX_PIN_ATTEMPTS) return limited;
        if (await check(sentAt)) {
          saveChallenge({ ...sent, expiresAt: checkedAt });
          if (redeemed) {
            await useRelated(redeemed, async (_row, saveRedeemed) =>
              saveRedeemed({ nextSendAt: sent.nextSendAt, wrongCount: 0, expiresAt: sentAt + CODE_WINDOW_MS }));
          }
          return null;
        }
        saveAttempts({
          nextSendAt: sent.nextSendAt,
          wrongCount: (prior?.wrongCount ?? 0) + 1,
          expiresAt: (window + 2) * CODE_WINDOW_MS,
        });
        return 'invalid_pin' as const;
      });
    });
  }

  private checkPhonePin(phone: string, pin: string, replayKey?: string) {
    const subject = `phone:${phone}`;
    return this.checkPin(subject, pin, (sentAt) => this.phoneCodes!.check(subject, phone, pin, sentAt), replayKey);
  }

  async signIn(phone: string, pin: string, replayKey?: string) {
    const failure = await this.checkPhonePin(phone, pin, replayKey && JSON.stringify(['sign-in', replayKey]));
    if (failure) return failure;
    return this.issueSession(await this.users!.findOrCreateByPhone(phone));
  }

  async signInByEmail(email: string, pin: string, replayKey?: string) {
    const subject = `sign-in:${email}`;
    const failure = await this.checkPin(subject, pin, (sentAt) => this.emailCodes!.check(subject, email, pin, sentAt), replayKey);
    if (failure) return failure;
    return this.issueSession(await this.users!.findOrCreateByEmail(email));
  }

  private async issueSession(user: UserAccount) {
    const token = `jk_${randomBytes(32).toString('base64url')}`;
    if (!await this.users!.createSession(user.id, digest(token))) return 'invalid_pin' as const;
    return { token };
  }

  async verifyPhone(userId: string, phone: string, pin: string, replayKey?: string) {
    const failure = await this.checkPhonePin(phone, pin, replayKey && JSON.stringify(['link', userId, replayKey]));
    if (failure) return failure;
    const result = await this.users!.confirmPhone(userId, phone);
    if (result === 'taken') return 'phone_taken' as const;
    return result === 'verified' ? true : 'invalid_pin' as const;
  }

  /** The account for a bearer token. Null: not signed in. 'unavailable': no user store is configured. */
  async authenticate(token: string | null): Promise<UserAccount | null | 'unavailable'> {
    if (!token) return null;
    if (token.startsWith('jk_')) return this.users?.findBySession(digest(token)) ?? 'unavailable';
    const phone = await this.auth?.fixturePhone(token);
    if (!phone) return null;
    if (!this.users) return 'unavailable';
    return this.users.findByPhone(phone);
  }

  beginErasure(token: string, key: string, allowed: boolean) {
    if (!this.users || !token.startsWith('jk_')) return;
    return this.users.beginErasure(digest(token), digest(key), allowed);
  }

  setRoles(userId: string, types: UserType[]) {
    return this.users!.updateTypes(userId, types);
  }

  /** `userId` must be the authenticated user's own id. */
  updateDetails(userId: string, details: UserDetails, settings?: SettingsPatch) {
    return this.users!.updateDetails(userId, details, settings);
  }

  readEmail(userId: string) {
    return this.users!.readEmail(userId);
  }

  saveEmail(userId: string, email: string) {
    return this.sendPin(`email:${userId}:${email}`, (sentAt) =>
      this.users!.saveEmail(userId, email, () => this.emailCodes!.send(userId, email, sentAt)));
  }

  async verifyEmail(userId: string, pin: string, replayKey?: string) {
    const address = await this.readEmail(userId);
    const email = address.pendingEmail ?? address.email;
    if (!email) return 'invalid_pin';
    const failure = await this.checkPin(`email:${userId}:${email}`, pin, (sentAt) => this.emailCodes!.check(userId, email, pin, sentAt), replayKey);
    if (failure) return failure;
    const confirmed = await this.users!.confirmEmail(userId, email);
    if (confirmed === 'taken') return 'email_taken';
    return confirmed === 'verified' ? true : 'invalid_pin';
  }

  readSettings(userId: string) {
    return this.users!.readSettings(userId);
  }

  updateSettings(userId: string, settings: SettingsPatch) {
    return this.users!.updateSettings(userId, settings);
  }

  /** `userId` must be the authenticated user's own id. */
  updatePhotoPath(userId: string, path: string, store: () => Promise<void>) {
    return this.users!.updatePhotoPath(userId, path, store);
  }
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function waitSeconds(nextSendAt: number | undefined, now: number) {
  return Math.max(0, Math.ceil(((nextSendAt ?? now) - now) / 1000));
}
