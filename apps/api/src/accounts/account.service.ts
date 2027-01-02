import { createHash, createHmac, randomBytes } from 'node:crypto';

import { ACCOUNT_WRITES_PER_MINUTE, CODE_LIMIT_WINDOW_SECONDS, CODES_PER_VISITOR, MAX_PIN_ATTEMPTS, PIN_RESEND_WAIT_SECONDS, SMS_CODES_TOTAL, type PhoneChannel, type SettingsPatch, type UserType } from '@jeeker/shared';

import type { AuthAdapter } from '../adapters/auth';
import type { EmailCodes } from '../email/codes';
import type { PhoneCodes } from './phone-codes';
import { CODE_WINDOW_MS } from './verification-code';
import { memorySignInAttempts, type SignInAttempts } from './sign-in-attempts';
import type { UserAccount, UserDetails, UserRepository } from './user.repository';

/** A refused code request. Without a reason it is only the wait between two codes to one destination. */
export interface CodeWait {
  retryAfterSeconds: number;
  reason?: 'new_pin_required' | 'too_many_codes' | 'sms_paused';
}

/**
 * A checked Google answer that the browser or the app holds until it is signed in. Google answered between
 * `startedAt` and `issuedAt`: signing in counts the first, adding Google the second. The website knows only one time.
 */
export type SocialTicket = {
  provider: 'google'; subject: string; id: string; issuedAt: number; startedAt: number; expiresAt: number;
};

/**
 * Account business rules, with no HTTP in it: sign-in with its resend wait and wrong-PIN cap, then
 * roles and details. Routes check can() first. Nothing here logs a phone number, PIN or token.
 * Phone sign-in and email verification have independent providers.
 */
export class AccountService {
  // Without the settings for a shared counter, sign-in is off and each process counts changes for itself.
  private readonly counters: SignInAttempts;

  constructor(
    private readonly users?: UserRepository,
    private readonly auth?: AuthAdapter,
    private readonly now: () => number = Date.now,
    private readonly emailCodes?: EmailCodes,
    private readonly attempts: SignInAttempts | null = memorySignInAttempts(),
    private readonly attemptSecret: string | Buffer = randomBytes(32),
    private readonly phoneCodes?: PhoneCodes,
    private readonly codeLimits: { perVisitor?: number; smsTotal?: number; accountWrites?: number } = {},
  ) {
    this.counters = attempts ?? memorySignInAttempts();
  }

  get signInAvailable() {
    return Boolean(this.users && this.phoneCodes && this.attempts);
  }

  get emailAvailable() {
    return Boolean(this.users && this.emailCodes && this.attempts);
  }

  get socialAvailable() {
    return Boolean(this.users && this.attempts);
  }

  private key(subject: string, window?: number | string) {
    return createHmac('sha256', this.attemptSecret).update(JSON.stringify(['sign-in-attempts', subject, window])).digest('hex');
  }

  /** Counts one more for this account. Over the limit: the seconds until the window ends. */
  async waitFor(name: string, userId: string, limit: number, windowMs: number): Promise<number | undefined> {
    const now = this.now();
    const { used, endsAt } = await this.counters.count(this.key(`${name}:${userId}`), now, windowMs);
    return used > limit ? Math.max(1, waitSeconds(endsAt, now)) : undefined;
  }

  writeWait(userId: string) {
    return this.waitFor('account-writes', userId, this.codeLimits.accountWrites ?? ACCOUNT_WRITES_PER_MINUTE, 60_000);
  }

  /** `address` is the visitor's, from clientAddress(). Only its HMAC is stored. */
  private async sendPin<T>(
    subject: string, address: string, sms: boolean, send: (sentAt: number) => Promise<T>, throttleKey?: string,
  ) {
    const { perVisitor = CODES_PER_VISITOR, smsTotal = SMS_CODES_TOTAL } = this.codeLimits;
    const reservation = await this.attempts!.use(this.key(subject), this.now(), async (prior, save, useRelated) => {
      const now = this.now();
      const codeWindow = Math.floor(now / CODE_WINDOW_MS);
      // Keep destination and its code window ahead of the visitor and SMS total locks.
      const locked = await useRelated(this.key(subject, codeWindow), async (attempt) =>
        (attempt?.wrongCount ?? 0) >= MAX_PIN_ATTEMPTS ? pinLockWait(codeWindow, prior?.nextSendAt, now) : undefined);
      if (locked) return locked;
      const wait = waitSeconds(prior?.nextSendAt, now);
      if (wait) return { retryAfterSeconds: wait };

      const windowMs = CODE_LIMIT_WINDOW_SECONDS * 1000;
      const window = Math.floor(now / windowMs);
      const end = (window + 1) * windowMs;
      const counted = (count: number) => ({ nextSendAt: end, wrongCount: count, expiresAt: end });
      const refused = (reason: CodeWait['reason']): CodeWait => ({ retryAfterSeconds: Math.max(1, waitSeconds(end, now)), reason });
      const limited = await useRelated(this.key(`code-visitor:${address}`, window), async (visitor, saveVisitor) => {
        const used = visitor?.wrongCount ?? 0;
        if (used >= perVisitor) return refused('too_many_codes');
        if (sms) {
          const paused = await useRelated(this.key('sms-total', window), async (total, saveTotal) => {
            const sent = total?.wrongCount ?? 0;
            if (sent >= smsTotal) return refused('sms_paused');
            saveTotal(counted(sent + 1));
          });
          if (paused) return paused;
        }
        saveVisitor(counted(used + 1));
      });
      if (limited) return limited;
      save({
        nextSendAt: now + PIN_RESEND_WAIT_SECONDS * 1000,
        wrongCount: 0,
        expiresAt: now + CODE_WINDOW_MS,
      });
      return now;
    }, throttleKey);
    return typeof reservation === 'number' ? send(reservation) : reservation;
  }

  requestPin(phone: string, channel: PhoneChannel, address: string, userId?: string) {
    if (!this.phoneCodes?.available(channel)) return 'sign_in_unavailable' as const;
    const subject = `phone:${phone}`;
    return this.sendPin(subject, address, channel === 'sms', (sentAt) => this.phoneCodes!.send(subject, phone, sentAt, channel),
      userId && this.key(`phone-send:${userId}`));
  }

  requestEmailPin(email: string, address: string) {
    const subject = `sign-in:${email}`;
    return this.sendPin(subject, address, false, async (sentAt) => {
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
        if ((prior?.wrongCount ?? 0) >= MAX_PIN_ATTEMPTS) return pinLockWait(window, sent.nextSendAt, checkedAt);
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

  /**
   * A known Google account turns the ticket into one session, which only the same request can repeat.
   * An unknown one leaves the ticket unused: the person signs in with a code and then adds Google.
   */
  async signInBySocial({ provider, subject, id, startedAt, expiresAt }: SocialTicket, replayKey?: string) {
    const user = await this.users!.findBySocial(provider, subject);
    const redeemed = user && replayKey && this.key(`social-ticket:${id}`, `redeemed:${user.id}:${replayKey}`);
    const row = { nextSendAt: expiresAt, wrongCount: 1, expiresAt };
    const used = await this.attempts!.use(this.key(`social-ticket:${id}`), this.now(), async (prior, save, useRelated) => {
      if (prior) return !(redeemed && await useRelated(redeemed, async (earlier) => earlier));
      if (!user) return false;
      save(row);
      if (redeemed) await useRelated(redeemed, async (_row, saveRedeemed) => saveRedeemed(row));
      return false;
    });
    if (used) return 'ticket_used' as const;
    if (!user) return 'code_required' as const;
    // The account may have lost Google since the first look: then there is no session.
    const session = await this.issueSession(user, { provider, subject, issuedAt: startedAt });
    return typeof session === 'string' ? 'ticket_used' as const : session;
  }

  /** Adds Google to the account of this session. Then the ticket opens no session. */
  async addSocial(token: string | null, { provider, subject, id, issuedAt, expiresAt }: SocialTicket) {
    if (!token?.startsWith('jk_') || !await this.users!.addSocial(digest(token), provider, subject, issuedAt)) return false;
    await this.attempts!.use(this.key(`social-ticket:${id}`), this.now(), async (_prior, save) =>
      save({ nextSendAt: expiresAt, wrongCount: 1, expiresAt }));
    return true;
  }

  /** Google goes, with the sessions that it opened. The session of this token stays. */
  async removeSocial(userId: string, token: string | null, provider: SocialTicket['provider']) {
    await this.users!.removeSocial(userId, digest(token ?? ''), provider);
  }

  private async issueSession({ id }: { id: string }, via?: Pick<SocialTicket, 'provider' | 'subject' | 'issuedAt'>) {
    const token = `jk_${randomBytes(32).toString('base64url')}`;
    const created = via ? await this.users!.createSocialSession(id, digest(token), via.provider, via.subject, via.issuedAt)
      : await this.users!.createSession(id, digest(token));
    if (!created) return 'invalid_pin' as const;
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
    return this.users.findById((await this.users.findOrCreateByPhone(phone)).id);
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

  saveEmail(userId: string, email: string, address: string) {
    return this.sendPin(`email:${userId}:${email}`, address, false, (sentAt) =>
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

/** What a session is stored as. Null: a test sign-in, which has no stored session. */
export function sessionDigest(token: string | null) {
  return token?.startsWith('jk_') ? digest(token) : null;
}

function waitSeconds(nextSendAt: number | undefined, now: number) {
  return Math.max(0, Math.ceil(((nextSendAt ?? now) - now) / 1000));
}

function pinLockWait(window: number, nextSendAt: number | undefined, now: number): CodeWait {
  const end = Math.max((window + 1) * CODE_WINDOW_MS, nextSendAt ?? now);
  return { reason: 'new_pin_required', retryAfterSeconds: Math.max(1, waitSeconds(end, now)) };
}
