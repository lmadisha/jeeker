import { MAX_PIN_ATTEMPTS, PIN_RESEND_WAIT_SECONDS, type UserType } from '@jeeker/shared';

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

  private resendWaitSeconds(phone: string): number {
    return Math.max(0, Math.ceil(((this.nextPinAt.get(phone) ?? 0) - this.now()) / 1000));
  }

  async requestPin(phone: string): Promise<{ retryAfterSeconds: number } | null> {
    const retryAfterSeconds = this.resendWaitSeconds(phone);
    if (retryAfterSeconds > 0) return { retryAfterSeconds };
    await this.auth!.requestPin(phone);
    this.wrongPins.delete(phone);
    this.nextPinAt.set(phone, this.now() + PIN_RESEND_WAIT_SECONDS * 1000);
    return null;
  }

  /** A session token, or why not. Creates the account on the first successful sign-in. */
  async signIn(phone: string, pin: string): Promise<{ token: string } | { retryAfterSeconds: number } | 'invalid_pin'> {
    if ((this.wrongPins.get(phone) ?? 0) >= MAX_PIN_ATTEMPTS) {
      return { retryAfterSeconds: Math.max(1, this.resendWaitSeconds(phone)) };
    }
    const session = await this.auth!.verifyPin(phone, pin);
    if (!session) {
      this.wrongPins.set(phone, (this.wrongPins.get(phone) ?? 0) + 1);
      return 'invalid_pin';
    }
    this.wrongPins.delete(phone);
    await this.users!.findOrCreateByPhone(phone);
    return { token: session.token };
  }

  /** The account for a bearer token. Null: not signed in. 'unavailable': no user store is configured. */
  async authenticate(token: string | null): Promise<UserAccount | null | 'unavailable'> {
    const phone = this.auth && token ? await this.auth.authenticate(token) : null;
    if (!phone) return null;
    if (!this.users) return 'unavailable';
    return this.users.findByPhone(phone);
  }

  setRoles(userId: string, types: UserType[]) {
    return this.users!.updateTypes(userId, types);
  }

  /** `userId` must be the authenticated user's own id. */
  updateDetails(userId: string, details: UserDetails) {
    return this.users!.updateDetails(userId, details);
  }

  /** `userId` must be the authenticated user's own id. */
  updatePhotoPath(userId: string, path: string) {
    return this.users!.updatePhotoPath(userId, path);
  }
}
