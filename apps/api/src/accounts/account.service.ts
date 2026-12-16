import { createHash, createHmac, randomBytes } from 'node:crypto';

import { MAX_PIN_ATTEMPTS, PIN_RESEND_WAIT_SECONDS, type SettingsPatch, type UserType } from '@jeeker/shared';

import type { AuthAdapter } from '../adapters/auth';
import type { UserAccount, UserDetails, UserRepository } from './user.repository';

/**
 * Account business rules, with no HTTP in it: sign-in with its resend wait and wrong-PIN cap, then
 * roles and details. Routes check can() first. Nothing here logs a phone number, PIN or token.
 * Both dependencies are optional because production has no sign-in provider yet (#61).
 */
export class AccountService {
  // ponytail: in-memory, per process. Replace with the database when the real provider lands.
  private readonly nextPinAt = new Map<string, number>();
  private readonly phoneKey = randomBytes(32);
  /** Wrong PINs since the last PIN was sent, by phone. At the cap the pending PIN is dead. */
  private readonly wrongPins = new Map<string, number>();

  constructor(
    private readonly users?: UserRepository,
    private readonly auth?: AuthAdapter,
    private readonly now: () => number = Date.now,
  ) {}

  get signInAvailable() {
    return Boolean(this.users && this.auth);
  }

  private phoneDigest(phone: string) {
    return createHmac('sha256', this.phoneKey).update(phone).digest('hex');
  }

  private resendWaitSeconds(phoneDigest: string): number {
    return Math.max(0, Math.ceil(((this.nextPinAt.get(phoneDigest) ?? 0) - this.now()) / 1000));
  }

  async requestPin(phone: string): Promise<{ retryAfterSeconds: number } | null> {
    const key = this.phoneDigest(phone);
    const retryAfterSeconds = this.resendWaitSeconds(key);
    if (retryAfterSeconds > 0) return { retryAfterSeconds };
    await this.auth!.requestPin(phone);
    this.wrongPins.delete(key);
    this.nextPinAt.set(key, this.now() + PIN_RESEND_WAIT_SECONDS * 1000);
    return null;
  }

  /** A session token, or why not. Creates the account on the first successful sign-in. */
  async signIn(phone: string, pin: string): Promise<{ token: string } | { retryAfterSeconds: number } | 'invalid_pin'> {
    const key = this.phoneDigest(phone);
    if ((this.wrongPins.get(key) ?? 0) >= MAX_PIN_ATTEMPTS) {
      return { retryAfterSeconds: Math.max(1, this.resendWaitSeconds(key)) };
    }
    const existing = await this.users!.findByPhone(phone);
    if (!await this.auth!.verifyPin(phone, pin)) {
      this.wrongPins.set(key, (this.wrongPins.get(key) ?? 0) + 1);
      return 'invalid_pin';
    }
    this.wrongPins.delete(key);
    const user = existing ?? await this.users!.findOrCreateByPhone(phone);
    const token = `jk_${randomBytes(32).toString('base64url')}`;
    if (!await this.users!.createSession(user.id, digest(token))) return 'invalid_pin';
    return { token };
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
