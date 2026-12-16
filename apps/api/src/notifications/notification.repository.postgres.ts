import { NOTIFICATIONS_PAGE_SIZE, type AppNotification } from '@jeeker/shared';

import type { Db, Tx } from '../db';
import { noticeCursor, type Notice, type NotificationRepository } from './notification.repository';

const isoTime = (column: string) => `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const columns = `id, kind, path, params, ${isoTime('read_at')} as read_at, ${isoTime('created_at')} as created_at`;

/**
 * Run notification work inside a savepoint so a failure (a policy, a check, a bad read) is undone
 * alone and never rolls back or fails the event's transaction. Logs a fixed string, no ids.
 */
export async function safely<T>(tx: Tx, work: () => Promise<T>, fallback: T): Promise<T> {
  await tx.query('savepoint notice');
  try {
    const result = await work();
    await tx.query('release savepoint notice');
    return result;
  } catch {
    await tx.query('rollback to savepoint notice');
    console.error('Notification could not be saved');
    return fallback;
  }
}

/**
 * Store one notification inside the event's own transaction, isolated by a savepoint. The unique index
 * on an unread chat notification per thread makes a second one a no-op. Returns whether a row was
 * written (no RETURNING: the author may not read the recipient's rows).
 */
export function insertNotice(tx: Tx, { userId, kind, path, params }: Notice): Promise<boolean> {
  return safely(tx, async () => {
    const result = await tx.query(
      `insert into public.notifications (user_id, kind, path, params) select $1, $2, $3, $4
       where public.notice_enabled($1, $2, $3, $4)
       on conflict do nothing`,
      [userId, kind, path, JSON.stringify(params)],
    );
    return result.rowCount === 1;
  }, false);
}

export class PostgresNotificationRepository implements NotificationRepository {
  constructor(private readonly db: Db) {}

  list(userId: string, before: { created_at: string; id: string } | null) {
    return this.db.asUser(userId, async (tx) => {
      const { rows } = await tx.query<AppNotification>(
        `select ${columns} from public.notifications
          where user_id = $1 and ($2::timestamptz is null or (created_at, id) < ($2::timestamptz, $3::uuid))
          order by created_at desc, id desc limit $4`,
        [userId, before?.created_at ?? null, before?.id ?? null, NOTIFICATIONS_PAGE_SIZE + 1],
      );
      const { rows: [count] } = await tx.query<{ unread: string }>(
        'select count(*) as unread from public.notifications where user_id = $1 and read_at is null', [userId],
      );
      const notifications = rows.slice(0, NOTIFICATIONS_PAGE_SIZE);
      return {
        notifications, unread: Number(count!.unread),
        next_cursor: rows.length > NOTIFICATIONS_PAGE_SIZE ? noticeCursor(notifications.at(-1)!) : null,
      };
    });
  }

  markRead(userId: string, input: { ids: string[] } | { all: true }) {
    return this.db.asUser(userId, async (tx) => {
      await tx.query(
        `update public.notifications set read_at = now()
          where user_id = $1 and read_at is null and ($2::boolean or id = any($3::uuid[]))`,
        [userId, 'all' in input, 'ids' in input ? input.ids : []],
      );
    });
  }
}
