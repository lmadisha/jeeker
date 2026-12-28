import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { expect, test, vi } from 'vitest';

import { PostgresUserRepository } from '../accounts/user.repository.postgres';
import { PostgresBookingRepository } from '../bookings/booking.repository.postgres';
import { PostgresChatRepository } from '../chat/chat.repository.postgres';
import { createDb, createSystemDb } from '../db';
import { PostgresJobRepository } from '../jobs/job.repository.postgres';
import { PostgresLedgerRepository } from '../ledger/ledger.repository.postgres';
import { fundFromPaymentEvent } from '../payments/funding.service';
import type { Notice, NoticeSink } from './notification.repository';
import { PostgresNotificationRepository } from './notification.repository.postgres';

const owner = process.env.TEST_DATABASE_URL;
const appUrl = process.env.TEST_APP_DATABASE_URL;
const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;

test.skipIf(!owner || !appUrl || !systemUrl)('the four events each write one notification under RLS', async () => {
  const admin = new Client({ connectionString: owner });
  await admin.connect();
  const systemDb = createSystemDb(systemUrl!);
  const db = createDb(appUrl!, systemDb);
  try {
    const [client, worker, stranger, category, offering, job] = Array.from({ length: 6 }, () => randomUUID()) as [string, string, string, string, string, string];
    for (const [id, column] of [[client, 'is_client'], [worker, 'is_worker'], [stranger, 'is_client']] as const) {
      await admin.query(`insert into users (id, phone, ${column}, email, email_verified_at) values ($1, $2, true, $3, now())`, [id, `test:${id}`, `${id}@example.net`]);
    }
    await admin.query('insert into categories (id, name) values ($1, $2)', [category, `Notice test ${category}`]);
    await admin.query(
      `insert into offerings (id, worker_id, category_id, base_location) values ($1, $2, $3, 'SRID=4326;POINT(18 -33)')`,
      [offering, worker, category],
    );
    await admin.query(
      `insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
       values ($1, $2, $3, 'Notice test job', 'Fixture', now() + interval '1 day', 'SRID=4326;POINT(18 -33)', 'Private', 10000, 'open')`,
      [job, client, category],
    );
    const notices = new PostgresNotificationRepository(db);
    const delivered: Notice['kind'][] = [];
    const sink = vi.fn(async (notice: Notice) => {
      const page = await notices.list(notice.userId, null);
      if (page.notifications.some(({ kind, path }) => kind === notice.kind && path === notice.path)) {
        delivered.push(notice.kind);
      }
    });
    const kinds = async (userId: string) => (await notices.list(userId, null)).notifications.map((n) => n.kind);

    // Application: the client is told, in the worker's own transaction.
    const application = await new PostgresJobRepository(db, sink).apply(worker, job, null);
    expect(delivered).toEqual(['application']);
    if (typeof application === 'string' || 'kind' in application) throw new Error(JSON.stringify(application));
    expect(await kinds(client)).toEqual(['application']);
    expect((await notices.list(client, null)).notifications[0]).toMatchObject({
      path: `/jobs/${job}/applicants`, params: { job_title: 'Notice test job' }, read_at: null,
    });
    expect(await new PostgresJobRepository(db, sink).apply(worker, job, null)).toBe('already_applied');
    expect(sink).toHaveBeenCalledTimes(1);
    expect(await kinds(worker)).toEqual([]);

    // Hire: the worker is told.
    const booking = await new PostgresBookingRepository(db, sink).hire(client, application.id);
    expect(delivered.at(-1)).toBe('hire');
    if (typeof booking === 'string') throw new Error(booking);
    expect((await notices.list(worker, null)).notifications).toMatchObject([
      { kind: 'hire', path: `/bookings/${booking.id}`, params: { job_title: 'Notice test job' } },
    ]);

    // Messages: one unread notification per thread, a new one after it is read.
    const chats = new PostgresChatRepository(db, sink);
    await chats.sendMessage(client, application.id, 'Hello there', 'one');
    expect(delivered.at(-1)).toBe('message');
    await chats.sendMessage(client, application.id, 'Anyone home?', 'two');
    await chats.sendMessage(client, application.id, 'Anyone home?', 'two');
    const messages = (await notices.list(worker, null)).notifications.filter((n) => n.kind === 'message');
    expect(messages).toHaveLength(1);
    expect(JSON.stringify(messages)).not.toContain('Hello there');
    expect(sink.mock.calls.filter(([n]) => n.kind === 'message')).toHaveLength(1);
    expect(await chats.listMessages(worker, application.id)).toMatchObject({
      messages: [{ body: 'Hello there' }, { body: 'Anyone home?' }],
    });
    expect((await notices.list(worker, null)).notifications).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: messages[0]!.id, read_at: expect.any(String) }),
      expect.objectContaining({ kind: 'hire', read_at: null }),
    ]));
    const accounts = new PostgresUserRepository(db, systemDb);
    await accounts.updateSettings(worker, { notifications: { message: false } });
    const listBefore = await notices.list(worker, null);
    expect(await chats.sendMessage(client, application.id, 'Muted', 'muted')).toMatchObject({ body: 'Muted' });
    expect(await notices.list(worker, null)).toEqual(listBefore);
    expect(sink.mock.calls.filter(([n]) => n.kind === 'message')).toHaveLength(1);

    await accounts.updateSettings(worker, { notifications: { message: true } });
    await chats.sendMessage(client, application.id, 'Third', 'three');
    const updated = (await notices.list(worker, null)).notifications.filter((n) => n.kind === 'message');
    expect(updated).toMatchObject([{ read_at: null, path: `/chats/${application.id}` }, { id: messages[0]!.id }]);
    expect(updated[0]!.id).not.toBe(messages[0]!.id);
    expect(sink.mock.calls.filter(([n]) => n.kind === 'message')).toHaveLength(2);

    // Payment: the verified provider message tells both sides, once.
    await accounts.updateSettings(worker, { notifications: { payment: false } });
    const event = {
      id: `evt-${randomUUID()}`, type: 'CHARGE_SUCCEEDED' as const, reference: booking.id,
      amount: { cents: booking.total_cents, currency: 'ZAR' },
    };
    const ledger = new PostgresLedgerRepository(systemDb);
    expect(await fundFromPaymentEvent(systemDb, ledger, event, sink)).toBe('funded');
    expect(delivered.slice(-2)).toEqual(['payment', 'payment']);
    expect(await fundFromPaymentEvent(systemDb, ledger, event, sink)).toBe('replayed');
    for (const user of [worker, client]) {
      expect((await notices.list(user, null)).notifications.filter((n) => n.kind === 'payment')).toMatchObject([
        { path: `/bookings/${booking.id}`, params: { job_title: 'Notice test job' } },
      ]);
    }
    expect(sink.mock.calls.filter(([n]) => n.kind === 'payment')).toHaveLength(2);

    // Privacy and marking read: a stranger sees nothing and cannot mark another user's rows.
    expect(await notices.list(stranger, null)).toEqual({ notifications: [], unread: 0, next_cursor: null });
    await notices.markRead(stranger, { all: true });
    expect((await notices.list(client, null)).unread).toBe(2);
    await notices.markRead(client, { all: true });
    expect((await notices.list(client, null)).unread).toBe(0);
    expect((await notices.list(worker, null)).unread).toBeGreaterThan(0);
  } finally {
    await Promise.all([admin.end(), db.end(), systemDb.end()]);
  }
}, 30_000);

// A job title too long for a notification's params makes every notice insert fail its check.
test.skipIf(!owner || !appUrl || !systemUrl)('a notice that cannot be saved never blocks apply, hire, a message or funding', async () => {
  const admin = new Client({ connectionString: owner });
  await admin.connect();
  const systemDb = createSystemDb(systemUrl!);
  const db = createDb(appUrl!, systemDb);
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const [client, worker, category, offering, job] = Array.from({ length: 5 }, () => randomUUID()) as [string, string, string, string, string];
    for (const [id, column] of [[client, 'is_client'], [worker, 'is_worker']] as const) {
      await admin.query(`insert into users (id, phone, ${column}, email, email_verified_at) values ($1, $2, true, $3, now())`, [id, `test:${id}`, `${id}@example.net`]);
    }
    await admin.query('insert into categories (id, name) values ($1, $2)', [category, `Notice fail ${category}`]);
    await admin.query(
      `insert into offerings (id, worker_id, category_id, base_location) values ($1, $2, $3, 'SRID=4326;POINT(18 -33)')`,
      [offering, worker, category],
    );
    await admin.query(
      `insert into jobs (id, client_id, category_id, title, description, starts_at, location, address, price_cents, status)
       values ($1, $2, $3, $4, 'Fixture', now() + interval '1 day', 'SRID=4326;POINT(18 -33)', 'Private', 10000, 'open')`,
      [job, client, category, 'T'.repeat(2000)],
    );
    const sink = vi.fn<NoticeSink>().mockResolvedValue(undefined);
    const notices = new PostgresNotificationRepository(db);
    const application = await new PostgresJobRepository(db, sink).apply(worker, job, null);
    if (typeof application === 'string' || 'kind' in application) throw new Error(JSON.stringify(application));
    const booking = await new PostgresBookingRepository(db, sink).hire(client, application.id);
    if (typeof booking === 'string') throw new Error(booking);
    expect(await new PostgresChatRepository(db, sink).sendMessage(client, application.id, 'Hello', 'one')).toMatchObject({ body: 'Hello' });
    const event = {
      id: `evt-${randomUUID()}`, type: 'CHARGE_SUCCEEDED' as const, reference: booking.id,
      amount: { cents: booking.total_cents, currency: 'ZAR' },
    };
    expect(await fundFromPaymentEvent(systemDb, new PostgresLedgerRepository(systemDb), event, sink)).toBe('funded');
    const { rows: [saved] } = await admin.query('select status from bookings where id = $1', [booking.id]);
    expect(saved.status).toBe('funded');
    expect((await admin.query('select 1 from ledger_entries where booking_id = $1', [booking.id])).rowCount).toBe(1);
    // Every notice carries the long title, so none could be saved, and none was pushed.
    expect((await notices.list(worker, null)).notifications).toEqual([]);
    expect((await notices.list(client, null)).notifications).toEqual([]);
    expect(sink).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith('Notification could not be saved');
  } finally {
    error.mockRestore();
    await Promise.all([admin.end(), db.end(), systemDb.end()]);
  }
}, 30_000);
