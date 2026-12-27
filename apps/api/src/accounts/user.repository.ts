import type { AdminLevel, SettingsPatch, UserType } from '@jeeker/shared';

/**
 * The account fields GET /v1/me needs. Booleans stand in for the payout token,
 * and the date of birth is not here at all, so neither can leak into a response.
 */
export interface UserAccount {
  id: string;
  phone?: string | null;
  pendingEmail?: string | null;
  email?: string | null;
  emailVerified?: boolean;
  firstName?: string | null;
  surname?: string | null;
  photoPath?: string | null;
  settings?: SettingsPatch;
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
  /** YYYY-MM-DD. Optional when updating saved names. */
  dateOfBirth?: string;
}

export type ErasureTask = { id: string; paths: string[]; bookings?: { id: string; worker: boolean }[] };
export type ErasureResult = { state: 'pending'; task: ErasureTask } |
  { state: 'blocked' | 'forbidden' | 'signed_out' | 'deleted' };

/**
 * The Postgres version (user.repository.postgres.ts) runs each call in a transaction that sets
 * app.user_id or app.system. Callers pass only the authenticated user's own id: the system-context
 * writes below trust it. Errors never carry a phone, name or date of birth.
 */
export type ConfirmEmailResult = 'verified' | 'taken' | 'stale';

export interface UserRepository {
  readEmail(id: string): Promise<{ email: string | null; emailVerified: boolean; pendingEmail: string | null }>;
  saveEmail(id: string, email: string, send: () => Promise<void>): Promise<boolean>;
  confirmEmail(id: string, email: string): Promise<ConfirmEmailResult>;
  findById(id: string): Promise<UserAccount | null>;
  /** Replaces the user's types and returns the updated account, or null when there is none. */
  updateTypes(id: string, types: UserType[]): Promise<UserAccount | null>;
  /**
   * Saves the details and returns the updated account, or null when there is none.
   * The date of birth is set once: while details are incomplete it is written; afterwards the
   * names may change but a different date returns 'dob_locked' and the same date is a no-op.
   * Sign-in creates the user before details exist, so the three columns are all set or all null.
   */
  updateDetails(id: string, details: UserDetails, settings?: SettingsPatch): Promise<UserAccount | 'dob_locked' | null>;
  readSettings(id: string): Promise<SettingsPatch>;
  updateSettings(id: string, settings: SettingsPatch): Promise<SettingsPatch>;
  /** Saves the private object path. Returns false if the account no longer exists. */
  updatePhotoPath(id: string, path: string, store?: () => Promise<void>): Promise<boolean>;
  /** The account for a phone number (E.164), or null. Never log the phone. */
  findByPhone(phone: string): Promise<UserAccount | null>;
  /** Returns the account for a phone number, creating a type-less one the first time. */
  findOrCreateByPhone(phone: string): Promise<UserAccount>;
  findOrCreateByEmail(email: string): Promise<UserAccount>;
  confirmPhone(id: string, phone: string): Promise<ConfirmEmailResult>;
  createSession(id: string, digest: string): Promise<boolean>;
  findBySession(digest: string): Promise<UserAccount | null>;
  beginErasure(session: string, request: string, allowStart: boolean): Promise<ErasureResult>;
  listErasures(): Promise<ErasureTask[]>;
  finishErasure(id: string): Promise<void>;
}
