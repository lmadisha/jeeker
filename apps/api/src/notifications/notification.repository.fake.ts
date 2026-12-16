import { randomUUID } from 'node:crypto';

import { isRequiredNotice, NOTIFICATIONS_PAGE_SIZE, type AppNotification } from '@jeeker/shared';

import { emitNotices, noticeCursor, type Notice, type NoticeSink, type NotificationRepository } from './notification.repository';

/** The in-memory notifications. `add` is what the other fake repositories call when their event happens. */
export class InMemoryNotificationRepository implements NotificationRepository {
  readonly rows: (AppNotification & { user_id: string })[] = [];
  private tick = Date.now();

  constructor(
    private readonly sink?: NoticeSink,
    private readonly enabled?: (notice: Notice) => Promise<boolean>,
  ) {}

  async add(notice: Notice): Promise<boolean> {
    const { userId, kind, path, params } = notice;
    if (!isRequiredNotice(kind) && this.enabled && !(await this.enabled(notice))) return false;
    // Same rule as the unique index in the database: one unread chat notification per thread.
    if (kind === 'message' && this.rows.some((row) => row.user_id === userId && row.path === path
      && row.kind === 'message' && row.read_at === null)) return false;
    this.rows.push({
      id: randomUUID(), user_id: userId, kind, path, params, read_at: null,
      created_at: new Date(++this.tick).toISOString().replace('Z', '000Z'),
    });
    await emitNotices(this.sink, [notice]);
    return true;
  }

  async list(userId: string, before: { created_at: string; id: string } | null) {
    const own = this.rows.filter((row) => row.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
    const rest = before ? own.filter((row) => row.created_at < before.created_at
      || (row.created_at === before.created_at && row.id < before.id)) : own;
    const page = rest.slice(0, NOTIFICATIONS_PAGE_SIZE).map(({ id, kind, path, params, read_at, created_at }) => ({
      id, kind, path, params, read_at, created_at,
    }));
    return {
      notifications: page, unread: own.filter((row) => row.read_at === null).length,
      next_cursor: rest.length > NOTIFICATIONS_PAGE_SIZE ? noticeCursor(page.at(-1)!) : null,
    };
  }

  markThreadRead(userId: string, path: string) {
    const row = this.rows.find((row) => row.user_id === userId && row.kind === 'message'
      && row.path === path && row.read_at === null);
    if (row) row.read_at = new Date().toISOString();
  }

  async markRead(userId: string, input: { ids: string[] } | { all: true }) {
    for (const row of this.rows) {
      if (row.user_id === userId && row.read_at === null && ('all' in input || input.ids.includes(row.id))) {
        row.read_at = new Date().toISOString();
      }
    }
  }
}
