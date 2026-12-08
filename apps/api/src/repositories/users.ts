import type { AdminLevel, UserType } from '@jeeker/shared';

/**
 * The account fields GET /v1/me needs. Booleans stand in for the payout token,
 * and the date of birth is not here at all, so neither can leak into a response.
 */
export interface UserAccount {
  id: string;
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

/** No database pool exists yet. The Postgres version sets app.user_id with set_config(..., true) in a transaction. */
export interface UserRepository {
  findById(id: string): Promise<UserAccount | null>;
  /** Replaces the user's types and returns the updated account, or null when there is none. */
  updateTypes(id: string, types: UserType[]): Promise<UserAccount | null>;
  /**
   * Saves the details and returns the updated account, or null when there is none.
   * The users table has first_name, surname and date_of_birth NOT NULL, but sign-in creates the user
   * before details exist: the Postgres version needs them nullable, or a separate table.
   */
  updateDetails(id: string, details: UserDetails): Promise<UserAccount | null>;
  /** Returns the account for a sign-in provider's user id, creating a type-less one the first time. */
  findOrCreateByProvider(providerUserId: string): Promise<UserAccount>;
}
