import type { SettingsPatch, SocialProvider, UserType } from '@jeeker/shared';

import { DbError, type Db, type SystemDb, type Tx } from '../db';
import type { ConfirmEmailResult, ErasureResult, ErasureTask, UserAccount, UserDetails, UserRepository } from './user.repository';

interface Row {
  id: string;
  phone: string | null;
  first_name: string | null;
  surname: string | null;
  photo_path: string | null;
  is_client: boolean;
  is_worker: boolean;
  id_verified: boolean;
  admin_level: UserAccount['adminLevel'];
  suspended: boolean;
  has_payout: boolean;
  details_complete: boolean;
}

interface ErasureRow {
  account_id: string;
  object_paths: string[];
  booking_scopes: ErasureTask['bookings'];
}

const erasureTask = (row: ErasureRow): ErasureTask => ({
  id: row.account_id, paths: row.object_paths, bookings: row.booking_scopes,
});

// date_of_birth, payout_recipient, phone and surname have no column grant: current_user_private_fields() answers
// for the signed-in user. Of the first two, only booleans leave this query.
const columns = `u.id, p.phone, u.first_name, p.surname, u.photo_path, u.is_client, u.is_worker, u.id_verified, u.admin_level,
  u.suspended_at is not null as suspended,
  p.payout_recipient is not null as has_payout,
  (u.first_name is not null and p.surname is not null and p.date_of_birth is not null) as details_complete`;
const ownSelect = `select ${columns} from public.users u
  left join public.current_user_private_fields() p on true`;

function toAccount(row: Row): UserAccount {
  const types: UserType[] = [];
  if (row.is_client) types.push('client');
  if (row.is_worker) types.push('worker');
  return {
    id: row.id,
    phone: row.phone,
    firstName: row.first_name,
    surname: row.surname,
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

async function saveSettings(tx: Tx, id: string, patch: SettingsPatch) {
  const { rows } = await tx.query<SettingsPatch>(
    `insert into public.user_settings as s (user_id, language, notifications)
     values ($1, coalesce($2, 'en'), $3)
     on conflict (user_id) do update set
       language = coalesce($2, s.language),
       notifications = s.notifications || excluded.notifications
     returning language, notifications`,
    [id, patch.language ?? null, JSON.stringify(patch.notifications ?? {})],
  );
  return rows[0]!;
}

export class PostgresUserRepository implements UserRepository {
  constructor(private readonly db: Db, private readonly systemDb: SystemDb) {}

  readEmail(id: string) {
    return this.db.asUser(id, async (tx) => {
      const { rows: [row] } = await tx.query<{
        email: string | null; email_verified: boolean; pending_email: string | null; providers: SocialProvider[];
      }>(
        `select *, public.current_user_pending_email() as pending_email, public.current_user_sign_in_providers() as providers
         from public.current_user_email()`,
      );
      return {
        email: row?.email ?? null, emailVerified: row?.email_verified ?? false, pendingEmail: row?.pending_email ?? null,
        socialProviders: row?.providers ?? [],
      };
    }).catch(erased({ email: null, emailVerified: false, pendingEmail: null, socialProviders: [] }));
  }

  async saveEmail(id: string, email: string, send: () => Promise<void>) {
    if (!await this.findById(id)) return false;
    await send();
    return this.db.asUser(id, async (tx) => {
      const { rowCount } = await tx.query(`update public.users set
        email = case when (select email_verified from public.current_user_email()) then
          (select email from public.current_user_email()) else $2 end,
        pending_email = case when (select email_verified from public.current_user_email())
          and $2 is distinct from (select email from public.current_user_email()) then $2 end
        where id = $1`, [id, email]);
      return Boolean(rowCount);
    }).catch(erased(false));
  }

  confirmEmail(id: string, email: string) {
    return this.db.asUser(id, async (tx) => {
      const { rows: [row] } = await tx.query<{ confirmed: ConfirmEmailResult }>(
        'select public.confirm_own_email($1) as confirmed', [email],
      );
      return row?.confirmed ?? 'stale';
    }).catch(erased<ConfirmEmailResult>('stale'));
  }

  findById(id: string) {
    return this.db.asUser(id, (tx) => one(tx, `${ownSelect} where u.id = $1`, [id])).catch(erased(null));
  }

  findOrCreateByPhone(phone: string) {
    return this.signIn('select public.sign_in_by_phone($1) as id', phone);
  }

  findOrCreateByEmail(email: string) {
    return this.signIn('select public.sign_in_by_email($1) as id', email);
  }

  // Only the id: the account may be erased right after this. createSession() refuses it then.
  private signIn(sql: string, address: string) {
    return this.systemDb.transaction(async (tx) => {
      const { rows: [row] } = await tx.query<{ id: string }>(sql, [address]);
      return row!;
    });
  }

  findBySocial(provider: 'google', subject: string) {
    return this.systemDb.transaction(async (tx) => {
      const { rows: [row] } = await tx.query<{ id: string | null }>(
        'select public.sign_in_by_provider($1, $2) as id', [provider, subject],
      );
      return row?.id ? { id: row.id } : null;
    });
  }

  addSocial(session: string, provider: SocialProvider, subject: string, issuedAt: number) {
    return this.systemDb.transaction(async (tx) => {
      const { rows: [row] } = await tx.query<{ added: boolean }>(
        'select public.add_sign_in_provider($1, $2, $3, $4) as added', [session, provider, subject, new Date(issuedAt)],
      );
      return row?.added ?? false;
    });
  }

  removeSocial(id: string, session: string, provider: SocialProvider) {
    return this.systemDb.transaction(async (tx) => {
      await tx.query('select public.remove_sign_in_provider($1, $2, $3)', [id, session, provider]);
    });
  }

  confirmPhone(id: string, phone: string) {
    return this.db.asUser(id, async (tx) => {
      const { rows: [row] } = await tx.query<{ confirmed: ConfirmEmailResult }>(
        'select public.confirm_account_phone($1, $2) as confirmed', [id, phone],
      );
      return row?.confirmed ?? 'stale';
    }).catch(erased<ConfirmEmailResult>('stale'));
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

  createSession(id: string, digest: string) {
    return this.systemDb.transaction(async (tx) => {
      const { rows: [row] } = await tx.query<{ created: boolean }>(
        'select public.create_account_session($1, $2) as created', [id, digest],
      );
      return row?.created ?? false;
    });
  }

  createSocialSession(id: string, digest: string, provider: SocialProvider, subject: string, issuedAt: number) {
    return this.systemDb.transaction(async (tx) => {
      const { rows: [row] } = await tx.query<{ created: boolean }>(
        'select public.create_provider_session($1, $2, $3, $4, $5) as created',
        [id, digest, provider, subject, new Date(issuedAt)],
      );
      return row?.created ?? false;
    });
  }

  findBySession(digest: string) {
    return this.db.asVisitor((tx) => one(tx, 'select * from public.account_for_session($1)', [digest]));
  }

  beginErasure(session: string, request: string, allowStart: boolean): Promise<ErasureResult> {
    return this.systemDb.transaction(async (tx) => {
      const { rows: [row] } = await tx.query<ErasureRow & { state: ErasureResult['state'] }>(
        'select * from public.begin_account_erasure($1, $2, $3)', [session, request, allowStart],
      );
      if (!row) return { state: 'signed_out' };
      return row.state === 'pending' ? { state: 'pending', task: erasureTask(row) } : { state: row.state };
    });
  }

  listErasures() {
    return this.systemDb.transaction(async (tx) => {
      const { rows } = await tx.query<ErasureRow>('select * from public.pending_account_erasures()');
      return rows.map(erasureTask);
    });
  }

  async finishErasure(id: string) {
    await this.systemDb.transaction((tx) => tx.query('select public.finish_account_erasure($1)', [id]));
  }

  readSettings(id: string) {
    return this.db.asUser(id, async (tx) => {
      const { rows } = await tx.query<SettingsPatch>(
        'select language, notifications from public.user_settings where user_id = $1', [id],
      );
      return rows[0] ?? {};
    });
  }

  updateSettings(id: string, settings: SettingsPatch) {
    return this.db.asUser(id, (tx) => saveSettings(tx, id, settings));
  }

  updatePhotoPath(id: string, path: string, store?: () => Promise<void>) {
    return this.db.asUser(id, async (tx) => {
      await store?.();
      const { rowCount } = await tx.query('update public.users set photo_path = $2 where id = $1', [id, path]);
      return rowCount === 1;
    }).catch(erased(false));
  }

  /**
   * The date of birth is set once, with the first details: first_name is null exactly when date_of_birth is
   * (users_details_all_or_none), and guard_user_update refuses a change of a saved date.
   */
  async updateDetails(id: string, details: UserDetails, settings?: SettingsPatch) {
    return this.db.asUser(id, async (tx) => {
      let saved = 0;
      if (details.dateOfBirth !== undefined) {
        const { rowCount } = await tx.query(
          'update public.users set first_name = $2, surname = $3, date_of_birth = $4 where id = $1 and first_name is null',
          [id, details.firstName, details.surname, details.dateOfBirth],
        );
        saved = rowCount ?? 0;
        if (!saved) {
          const { rows } = await tx.query<{ dob: string | null }>(
            'select date_of_birth::text as dob from public.current_user_private_fields()',
          );
          if (!rows[0]?.dob) return null;
          if (rows[0].dob !== details.dateOfBirth) return 'dob_locked';
        }
      }
      if (!saved) {
        const { rowCount } = await tx.query(
          'update public.users set first_name = $2, surname = $3 where id = $1 and first_name is not null',
          [id, details.firstName, details.surname],
        );
        if (!rowCount) return null;
      }
      const user = await one(tx, `${ownSelect} where u.id = $1`, [id]);
      if (settings && user) user.settings = await saveSettings(tx, id, settings);
      return user;
    }).catch(erased(null));
  }
}

function erased<T>(result: T) {
  return (error: unknown): T => {
    if (error instanceof DbError && error.constraint === 'erased_account') return result;
    throw error;
  };
}
