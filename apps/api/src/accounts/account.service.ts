import { createHash, createHmac, randomBytes } from 'node:crypto';

import { MAX_PIN_ATTEMPTS, PIN_RESEND_WAIT_SECONDS, type SettingsPatch, type UserType } from '@jeeker/shared';

import type { AuthAdapter } from '../adapters/auth';
import { EMAIL_CODE_WINDOW_MS, type EmailCodes } from '../email/codes';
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
  ) {}

  get signInAvailable() {
    return Boolean(this.users && this.auth && this.attempts);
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
        expiresAt: now + EMAIL_CODE_WINDOW_MS,
      });
      return now;
    }, throttleKey);
    return typeof reservation === 'number' ? send(reservation) : reservation;
  }

  requestPin(phone: string, userId?: string) {
    return this.sendPin(`phone:${phone}`, async () => {
      await this.auth!.requestPin(phone);
      return null;
    }, userId && this.key(`phone-send:${userId}`));
  }

  requestEmailPin(email: string) {
    const subject = `sign-in:${email}`;
    return this.sendPin(subject, async (sentAt) => {
      await this.emailCodes!.send(subject, email, sentAt);
      return null;
    });
  }

  private async checkEmailPin(
    subject: string, email: string, pin: string, attemptSubject = subject, replayKey?: string,
  ) {
    const now = this.now();
    // Keep resends and checks of the latest challenge serialized across API instances.
    return this.attempts!.use(this.key(attemptSubject), now, async (sent, saveChallenge, useRelated) => {
      if (!sent) return 'invalid_pin' as const;
      const sentAt = sent.nextSendAt - PIN_RESEND_WAIT_SECONDS * 1000;
      const checkedAt = this.now();
      if (sentAt + EMAIL_CODE_WINDOW_MS <= checkedAt) return 'invalid_pin' as const;
      const limited = { retryAfterSeconds: Math.max(1, waitSeconds(sent.nextSendAt, now)) };
      // A retry of the request that used this code, with its Idempotency-Key, succeeds on any instance.
      const redeemed = replayKey && this.key(attemptSubject, `redeemed:${sentAt}:${replayKey}:${pin}`);
      if (sent.expiresAt <= checkedAt) {
        return redeemed && await useRelated(redeemed, async (row) => row) ? null : limited;
      }
      const window = Math.floor(sentAt / EMAIL_CODE_WINDOW_MS);

      return useRelated(this.key(attemptSubject, window), async (prior, saveAttempts) => {
        if ((prior?.wrongCount ?? 0) >= MAX_PIN_ATTEMPTS) return limited;
        if (await this.emailCodes!.check(subject, email, pin, sentAt)) {
          saveChallenge({ ...sent, expiresAt: checkedAt });
          if (redeemed) {
            await useRelated(redeemed, async (_row, saveRedeemed) =>
              saveRedeemed({ nextSendAt: sent.nextSendAt, wrongCount: 0, expiresAt: sentAt + EMAIL_CODE_WINDOW_MS }));
          }
          return null;
        }
        saveAttempts({
          nextSendAt: sent.nextSendAt,
          wrongCount: (prior?.wrongCount ?? 0) + 1,
          expiresAt: (window + 2) * EMAIL_CODE_WINDOW_MS,
        });
        return 'invalid_pin' as const;
      });
    });
  }

  private async checkPhonePin(phone: string, pin: string) {
    const subject = `phone:${phone}`;
    const now = this.now();
    const reservation = await this.attempts!.use(this.key(subject), now, async (sent, _save, useRelated) => {
      // Legacy development fixtures can verify directly, without requesting a challenge.
      const window = sent ? sent.expiresAt - EMAIL_CODE_WINDOW_MS : 0;
      const key = this.key(subject, window);
      const pendingKey = this.key(subject, `pending:${window}`);
      return useRelated(key, (wrong, _saveWrong, usePending) =>
        usePending(pendingKey, async (pending, savePending): Promise<
          { retryAfterSeconds: number } | { key: string; pendingKey: string; expiresAt: number }
        > => {
          const activePending = pending && pending.expiresAt > now ? pending : undefined;
          const pendingCount = activePending?.wrongCount ?? 0;
          if ((wrong?.wrongCount ?? 0) + pendingCount >= MAX_PIN_ATTEMPTS) {
            return { retryAfterSeconds: Math.max(1, waitSeconds(sent?.nextSendAt, now)) };
          }
          const expiresAt = sent?.expiresAt ?? wrong?.expiresAt ?? activePending?.expiresAt ?? now + EMAIL_CODE_WINDOW_MS;
          savePending({ nextSendAt: sent?.nextSendAt ?? now, expiresAt, wrongCount: pendingCount + 1 });
          return { key, pendingKey, expiresAt };
        }));
    });
    if ('retryAfterSeconds' in reservation) return reservation;

    // A success clears settled failures. Other calls still at the provider keep their slots.
    // A provider error releases the slot without counting a wrong PIN.
    let valid: boolean | undefined;
    try {
      valid = await this.auth!.verifyPin(phone, pin);
    } finally {
      const finishedAt = this.now();
      if (reservation.expiresAt > finishedAt) {
        await this.attempts!.use(reservation.key, finishedAt, (wrong, saveWrong, useRelated) =>
          useRelated(reservation.pendingKey, async (pending, savePending) => {
            if (!pending || pending.expiresAt !== reservation.expiresAt) return;
            savePending({ ...pending, wrongCount: pending.wrongCount - 1 });
            if (valid !== undefined) saveWrong({ ...pending, wrongCount: valid ? 0 : (wrong?.wrongCount ?? 0) + 1 });
          }));
      }
    }
    return valid ? null : 'invalid_pin' as const;
  }

  async signIn(phone: string, pin: string) {
    const failure = await this.checkPhonePin(phone, pin);
    if (failure) return failure;
    return this.issueSession(await this.users!.findOrCreateByPhone(phone));
  }

  async signInByEmail(email: string, pin: string, replayKey?: string) {
    const failure = await this.checkEmailPin(`sign-in:${email}`, email, pin, `sign-in:${email}`, replayKey);
    if (failure) return failure;
    return this.issueSession(await this.users!.findOrCreateByEmail(email));
  }

  private async issueSession(user: UserAccount) {
    const token = `jk_${randomBytes(32).toString('base64url')}`;
    if (!await this.users!.createSession(user.id, digest(token))) return 'invalid_pin' as const;
    return { token };
  }

  async verifyPhone(userId: string, phone: string, pin: string) {
    const failure = await this.checkPhonePin(phone, pin);
    if (failure) return failure;
    const result = await this.users!.confirmPhone(userId, phone);
    if (result === 'taken') return 'phone_taken' as const;
    return result === 'verified' ? true : 'invalid_pin' as const;
  }

  /** The account for a bearer token. Null: not signed in. 'unavailable': no user store is configured. */
  async authenticate(token: string | null): Promise<UserAccount | null | 'unavailable'> {
    if (!token) return null;
    if (token.startsWith('jk_')) return this.users?.findBySession(digest(token)) ?? 'unavailable';
    const phone = await this.auth?.fixturePhone?.(token);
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
    const failure = await this.checkEmailPin(userId, email, pin, `email:${userId}:${email}`, replayKey);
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
