import type { UserType } from '@jeeker/shared';

import type { Db, Tx } from '../db';
import type { UserAccount, UserDetails, UserRepository } from './user.repository';

interface Row {
  id: string;
  first_name: string | null;
  photo_path: string | null;
  is_client: boolean;
  is_worker: boolean;
  id_verified: boolean;
  admin_level: UserAccount['adminLevel'];
  suspended: boolean;
  has_payout: boolean;
  details_complete: boolean;
}

// date_of_birth and payout_recipient have no column grant: they come from the SECURITY DEFINER
// functions, as booleans only. current_user_private_fields() answers for the signed-in user;
// user_private_fields(id) answers only in system context.
const columns = `u.id, u.first_name, u.photo_path, u.is_client, u.is_worker, u.id_verified, u.admin_level,
  u.suspended_at is not null as suspended,
  p.payout_recipient is not null as has_payout,
  (u.first_name is not null and u.surname is not null and p.date_of_birth is not null) as details_complete`;
const ownSelect = `select ${columns} from public.users u
  left join public.current_user_private_fields() p on true`;
const anySelect = `select ${columns} from public.users u
  left join lateral public.user_private_fields(u.id) p on true`;

function toAccount(row: Row): UserAccount {
  const types: UserType[] = [];
  if (row.is_client) types.push('client');
  if (row.is_worker) types.push('worker');
  return {
    id: row.id,
    firstName: row.first_name,
    photoPath: row.photo_path,
    types,
    idVerified: row.id_verified,
    hasPayoutAccount: row.has_payout,
    adminLevel: row.admin_level,
    suspended: row.suspended,
    detailsComplete: row.details_complete,
  };
}

async function one(tx: Tx, sql: string, params: unknown[]) {
  const { rows } = await tx.query<Row>(sql, params);
  return rows[0] ? toAccount(rows[0]) : null;
}

/** Identity is the phone number until the sign-in provider and identities table land (#61, #165). */
export class PostgresUserRepository implements UserRepository {
  constructor(private readonly db: Db) {}

  findById(id: string) {
    return this.db.asUser(id, (tx) => one(tx, `${ownSelect} where u.id = $1`, [id]));
  }

  /** System context: nobody is signed in to this account's id yet. */
  findByPhone(phone: string) {
    return this.db.asSystem((tx) => one(tx, `${anySelect} where u.phone = $1`, [phone]));
  }

  findOrCreateByPhone(phone: string) {
    return this.db.asSystem(async (tx) => {
      await tx.query('insert into public.users (phone) values ($1) on conflict (phone) do nothing', [phone]);
      return (await one(tx, `${anySelect} where u.phone = $1`, [phone]))!;
    });
  }

  updateTypes(id: string, types: UserType[]) {
    return this.db.asUser(id, async (tx) => {
      const { rowCount } = await tx.query('update public.users set is_client = $2, is_worker = $3 where id = $1', [
        id,
        types.includes('client'),
        types.includes('worker'),
      ]);
      return rowCount ? one(tx, `${ownSelect} where u.id = $1`, [id]) : null;
    });
  }

  updatePhotoPath(id: string, path: string) {
    return this.db.asUser(id, async (tx) => {
      const { rowCount } = await tx.query('update public.users set photo_path = $2 where id = $1', [id, path]);
      return rowCount === 1;
    });
  }

  /**
   * The date of birth is set once, in system context, while details are incomplete: guard_user_update
   * stops a user setting their own (#181). first_name is null exactly when date_of_birth is
   * (users_details_all_or_none), and the date column has no select grant. Afterwards the names
   * change as the user, and a different date is refused.
   */
  async updateDetails(id: string, details: UserDetails) {
    const first = await this.db.asSystem(async (tx) => {
      const { rowCount } = await tx.query(
        'update public.users set first_name = $2, surname = $3, date_of_birth = $4 where id = $1 and first_name is null',
        [id, details.firstName, details.surname, details.dateOfBirth],
      );
      if (rowCount) return one(tx, `${anySelect} where u.id = $1`, [id]);
      const { rows } = await tx.query<{ dob: string }>('select date_of_birth::text as dob from public.user_private_fields($1)', [id]);
      if (!rows[0]) return null;
      return rows[0].dob === details.dateOfBirth ? 'same_dob' : 'dob_locked';
    });
    if (first !== 'same_dob') return first;
    return this.db.asUser(id, async (tx) => {
      await tx.query('update public.users set first_name = $2, surname = $3 where id = $1', [id, details.firstName, details.surname]);
      return one(tx, `${ownSelect} where u.id = $1`, [id]);
    });
  }
}
