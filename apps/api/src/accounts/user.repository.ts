import type { AdminLevel, UserType } from '@jeeker/shared';

/**
 * The account fields GET /v1/me needs. Booleans stand in for the payout token,
 * and the date of birth is not here at all, so neither can leak into a response.
 */
export interface UserAccount {
  id: string;
  firstName?: string | null;
  photoPath?: string | null;
  types: UserType[];
  idVerified: boolean;
  hasPayoutAccount: boolean;
  adminLevel: AdminLevel | null;
  suspended: boolean;
  /** True once basic details (S-05) are saved. */
  detailsComplete: boolean;
}

/** Validated S-05 input. Personal data: never log it or put it in an error. */
export interface UserDetails {
  firstName: string;
  surname: string;
  /** YYYY-MM-DD */
  dateOfBirth: string;
}

/**
 * The Postgres version (user.repository.postgres.ts) runs each call in a transaction that sets
 * app.user_id or app.system. Callers pass only the authenticated user's own id: the system-context
 * writes below trust it. Errors never carry a phone, name or date of birth.
 */
export interface UserRepository {
  findById(id: string): Promise<UserAccount | null>;
  /** Replaces the user's types and returns the updated account, or null when there is none. */
  updateTypes(id: string, types: UserType[]): Promise<UserAccount | null>;
  /**
   * Saves the details and returns the updated account, or null when there is none.
   * The date of birth is set once: while details are incomplete it is written; afterwards the
   * names may change but a different date returns 'dob_locked' and the same date is a no-op.
   * Sign-in creates the user before details exist, so the three columns are all set or all null.
   */
  updateDetails(id: string, details: UserDetails): Promise<UserAccount | 'dob_locked' | null>;
  /** Saves the private object path. Returns false if the account no longer exists. */
  updatePhotoPath(id: string, path: string): Promise<boolean>;
  /** The account for a phone number (E.164), or null. Never log the phone. */
  findByPhone(phone: string): Promise<UserAccount | null>;
  /** Returns the account for a phone number, creating a type-less one the first time. */
  findOrCreateByPhone(phone: string): Promise<UserAccount>;
}
