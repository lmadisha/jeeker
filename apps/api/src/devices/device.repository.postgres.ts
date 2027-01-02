import type { DeviceRegistration } from '@jeeker/shared';

import type { Db, SystemDb } from '../db';
import type { DeviceRepository } from './device.repository';

export class PostgresDeviceRepository implements DeviceRepository {
  constructor(private readonly db: Db, private readonly systemDb: SystemDb) {}

  async register(userId: string, { token, platform }: DeviceRegistration, session: string | null) {
    await this.db.asUser(userId, async (tx) => {
      // Locks the token and takes it away from other accounts, which their policies hide from this one.
      await tx.query('select public.release_device_token($1)', [token]);
      await tx.query(
        `insert into public.device_tokens (user_id, token, platform, session_digest)
         values ($1, $2, $3, $4)
         on conflict (user_id, token) do update
         set platform = excluded.platform, session_digest = excluded.session_digest,
           updated_at = statement_timestamp()`,
        [userId, token, platform, session],
      );
    });
  }

  async remove(userId: string, token: string) {
    await this.db.asUser(userId, (tx) =>
      tx.query('delete from public.device_tokens where user_id = $1 and token = $2', [userId, token]),
    );
  }

  async list(userId: string) {
    const { rows } = await this.systemDb.transaction((tx) =>
      tx.query<{ token: string }>('select token from public.device_tokens_to_notify($1) as token', [userId]),
    );
    return rows.map(({ token }) => token);
  }

  async prune(userId: string, tokens: string[]) {
    await this.systemDb.transaction((tx) =>
      tx.query('delete from public.device_tokens where user_id = $1 and token = any($2)', [
        userId, tokens,
      ]),
    );
  }
}
