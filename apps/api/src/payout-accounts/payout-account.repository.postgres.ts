import type { Db } from '../db';
import type { PayoutAccountRepository } from './payout-account.repository';

export class PostgresPayoutAccountRepository implements PayoutAccountRepository {
  constructor(private readonly db: Db) {}

  async save(userId: string, token: string) {
    const { rows } = await this.db.asUser(userId, (tx) =>
      tx.query<{ updated_at: Date }>(
        `insert into public.payout_accounts (user_id, provider_token) values ($1, $2)
         on conflict (user_id) do update
         set provider_token = $2, updated_at = statement_timestamp()
         returning updated_at`,
        [userId, token],
      ),
    );
    return { updatedAt: rows[0]!.updated_at.toISOString() };
  }

  async find(userId: string) {
    const { rows } = await this.db.asUser(userId, (tx) =>
      tx.query<{ updated_at: Date }>(
        'select updated_at from public.payout_accounts where user_id = $1',
        [userId],
      ),
    );
    return rows[0] ? { updatedAt: rows[0].updated_at.toISOString() } : null;
  }
}
