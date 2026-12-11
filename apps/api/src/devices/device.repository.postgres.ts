import type { DeviceRegistration } from '@jeeker/shared';

import type { Db } from '../db';
import type { DeviceRepository } from './device.repository';

export class PostgresDeviceRepository implements DeviceRepository {
  constructor(private readonly db: Db) {}

  async register(userId: string, { token, platform }: DeviceRegistration) {
    await this.db.asSystem(async (tx) => {
      // Serialize claims for this token even while there is no row to lock.
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [token]);
      await tx.query('delete from public.device_tokens where token = $1 and user_id <> $2', [
        token, userId,
      ]);
      // Apply owner write policies in the same transaction as the system delete.
      await tx.query("select set_config('app.user_id', $1, true), set_config('app.system', 'off', true)", [userId]);
      await tx.query(
        `insert into public.device_tokens (user_id, token, platform)
         values ($1, $2, $3)
         on conflict (user_id, token) do update
         set platform = excluded.platform, updated_at = statement_timestamp()`,
        [userId, token, platform],
      );
    });
  }

  async remove(userId: string, token: string) {
    await this.db.asUser(userId, (tx) =>
      tx.query('delete from public.device_tokens where user_id = $1 and token = $2', [userId, token]),
    );
  }

  async list(userId: string) {
    const { rows } = await this.db.asSystem((tx) =>
      tx.query<{ token: string }>('select token from public.device_tokens where user_id = $1', [userId]),
    );
    return rows.map(({ token }) => token);
  }

  async prune(userId: string, tokens: string[]) {
    await this.db.asSystem((tx) =>
      tx.query('delete from public.device_tokens where user_id = $1 and token = any($2)', [
        userId, tokens,
      ]),
    );
  }
}
