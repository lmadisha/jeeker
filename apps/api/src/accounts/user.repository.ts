import type { AdminLevel, SettingsPatch, SocialProvider, UserType } from '@jeeker/shared';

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
 * The Postgres version (user.repository.postgres.ts) runs calls as the signed-in user; sign-in, sessions
 * and erasure run as jeeker_system. Callers pass only the authenticated user's own id: PostgreSQL
 * refuses an id without an account (JK007), the fake answers null or false. Errors never carry a phone,
 * name or date of birth.
 */
export type ConfirmEmailResult = 'verified' | 'taken' | 'stale';

export interface UserRepository {
  /** How the person signs in: the addresses for codes, and the providers that they added. */
  readEmail(id: string): Promise<{
    email: string | null; emailVerified: boolean; pendingEmail: string | null; socialProviders: SocialProvider[];
  }>;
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
  /** The id of the account for a phone number (E.164). The first time it creates one without a type. Never log the phone. */
  findOrCreateByPhone(phone: string): Promise<{ id: string }>;
  findOrCreateByEmail(email: string): Promise<{ id: string }>;
  confirmPhone(id: string, phone: string): Promise<ConfirmEmailResult>;
  /** The account that a Google account opens. Never a deleted or a staff account. */
  findBySocial(provider: 'google', subject: string): Promise<{ id: string } | null>;
  /**
   * Adds Google to the account of a fresh session (its digest) that is not older than Google's answer at
   * `issuedAt`. True when that account now has it.
   */
  addSocial(session: string, provider: SocialProvider, subject: string, issuedAt: number): Promise<boolean>;
  /** Ends the account's way in through this provider, and every session that it opened except `session` (a digest). */
  removeSocial(id: string, session: string, provider: SocialProvider): Promise<void>;
  createSession(id: string, digest: string): Promise<boolean>;
  /** A session that the provider opens. False when its answer at `issuedAt` does not open this account any more. */
  createSocialSession(id: string, digest: string, provider: SocialProvider, subject: string, issuedAt: number): Promise<boolean>;
  findBySession(digest: string): Promise<UserAccount | null>;
  beginErasure(session: string, request: string, allowStart: boolean): Promise<ErasureResult>;
  listErasures(): Promise<ErasureTask[]>;
  finishErasure(id: string): Promise<void>;
}
