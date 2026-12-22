import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';

import en from '../../../../packages/i18n/src/en.json';
import { createSystemDb, type SystemDb, type Tx } from '../db';
import { EmailOutbox } from './outbox';

const systemUrl = process.env.TEST_SYSTEM_DATABASE_URL;
const adminUrl = process.env.TEST_DATABASE_URL;
const systemDb = systemUrl ? createSystemDb(systemUrl) : undefined;
const admin = adminUrl ? new Pool({ connectionString: adminUrl }) : undefined;
const users: string[] = [];

async function fixture(kind = 'report_outcome', params: Record<string, string> = { outcome: 'closed' }) {
  const id = randomUUID();
  users.push(id);
  const address = `fixture-${id}@example.test`;
  await admin!.query('insert into public.users (id, phone, email, email_verified_at) values ($1, $2, $3, now())',
    [id, `test:${id}`, address]);
  await admin!.query(
    'insert into public.email_outbox (user_id, kind, dedupe_key, params, to_email) values ($1::uuid, $2, $1::uuid::text, $3, $4)',
    [id, kind, params, kind === 'account_deleted' ? address : null],
  );
  return { id, address };
}

async function state(id: string) {
  const { rows } = await admin!.query(
    'select *, extract(epoch from next_attempt_at - now())::integer as delay from public.email_outbox where user_id = $1', [id],
  );
  return rows[0];
}

it('coalesces concurrent kicks and keeps every caller alive through the rerun', async () => {
  const batch = () => {
    let finish!: () => void;
    const done = new Promise<void>((resolve) => { finish = resolve; });
    return { done, finish };
  };
  const first = batch();
  const rerun = batch();
  const claim = vi.fn().mockImplementationOnce(async () => {
    await first.done;
    return { rows: [] };
  }).mockImplementationOnce(async () => {
    await rerun.done;
    return { rows: [] };
  });
  const outbox = new EmailOutbox({ transaction: (run) => run({ query: claim as Tx['query'] }) }, { send: vi.fn() });
  const callers = [vi.fn(), vi.fn(), vi.fn()];
  for (const keepAlive of callers) outbox.kick(keepAlive);
  expect(claim).toHaveBeenCalledTimes(1);

  const settled = vi.fn();
  const allWork = Promise.all(callers.map((keepAlive) => {
    const work: Promise<void> = keepAlive.mock.calls[0]![0];
    return work.then(settled);
  }));
  first.finish();
  await vi.waitFor(() => expect(claim).toHaveBeenCalledTimes(2));
  expect(settled).not.toHaveBeenCalled();

  rerun.finish();
  await allWork;
  expect(settled).toHaveBeenCalledTimes(callers.length);
  expect(claim).toHaveBeenCalledTimes(2);
});

describe.skipIf(!systemDb || !admin)('email outbox on PostgreSQL', () => {
  beforeAll(async () => {
    // drain() takes every due email. Funded fixtures in other files stay (append-only ledger), and so do their emails.
    // Same local-only rule as scripts/test-db.sh.
    if (!/^postgres(ql)?:\/\/[^@/?]+@(127\.0\.0\.1|localhost):[0-9]+\/[^/?]+(\?sslmode=[a-z-]+)?$/.test(adminUrl!)) throw new Error('TEST_DATABASE_URL must be a local database.');
    await admin!.query('delete from public.email_outbox');
  });
  afterEach(async () => {
    await admin!.query('delete from public.users where id = any($1::uuid[])', [users.splice(0)]);
  });
  afterAll(async () => {
    await Promise.all([admin!.end(), systemDb!.end()]);
  });

  it('commits the claim before SMTP, sends current outcome copy, and marks sent', async () => {
    const { id, address } = await fixture();
    const send = vi.fn(async () => {
      expect(await state(id)).toMatchObject({ attempts: 1, sent_at: null });
    });
    await new EmailOutbox(systemDb!, { send }).drain();
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      to: address, text: expect.stringContaining(en.emails.outcomes.report.closed),
    }), 'report_outcome');
    expect(await state(id)).toMatchObject({ sent_at: expect.any(Date), params: {} });
  });

  it('claims each due row only when it is ready to send it', async () => {
    const first = await fixture();
    const second = await fixture();
    const send = vi.fn().mockImplementationOnce(async ({ to }: { to: string }) => {
      const other = to === first.address ? second : first;
      expect(await state(other.id)).toMatchObject({ attempts: 0 });
    });

    await expect(new EmailOutbox(systemDb!, { send }).drain()).resolves.toEqual({ sent: 2, failed: 0 });
    expect(send).toHaveBeenCalledTimes(2);
    for (const { id } of [first, second]) {
      expect(await state(id)).toMatchObject({ attempts: 1, sent_at: expect.any(Date) });
    }
  });

  it('retries with the four delays, then wipes the captured deletion address on failure', async () => {
    const { id, address } = await fixture('account_deleted', { jobTitle: 'Fixture payload' });
    const send = vi.fn().mockRejectedValue(new Error('SMTP rejected'));
    const outbox = new EmailOutbox(systemDb!, { send });
    for (const [index, minutes] of [1, 5, 30, 120].entries()) {
      await outbox.drain();
      const row = await state(id);
      expect(row).toMatchObject({ attempts: index + 1, failed_at: null, to_email: address, params: { jobTitle: 'Fixture payload' }, last_error: 'delivery_failed' });
      expect(Math.abs(row.delay - minutes * 60)).toBeLessThan(3);
      await outbox.drain();
      expect(send).toHaveBeenCalledTimes(index + 1);
      await admin!.query('update public.email_outbox set next_attempt_at = now() where user_id = $1', [id]);
    }
    await outbox.drain();
    expect(await state(id)).toMatchObject({ attempts: 5, failed_at: expect.any(Date), to_email: null, params: {} });
  });

  it('clears a capped claim whose final attempt was interrupted', async () => {
    const { id } = await fixture('account_deleted', { jobTitle: 'Fixture payload' });
    await admin!.query('update email_outbox set attempts = 5 where user_id = $1', [id]);
    const send = vi.fn();
    await expect(new EmailOutbox(systemDb!, { send }).drain()).resolves.toEqual({ sent: 0, failed: 1 });
    expect(send).not.toHaveBeenCalled();
    expect(await state(id)).toMatchObject({ failed_at: expect.any(Date), to_email: null, params: {} });
  });

  it('does not let a second worker send during an active delivery, even if its lease elapsed', async () => {
    const { id } = await fixture();
    let signalEntered!: () => void;
    let releaseDelivery!: () => void;
    const entered = new Promise<void>((resolve) => { signalEntered = resolve; });
    const release = new Promise<void>((resolve) => { releaseDelivery = resolve; });
    const send = vi.fn(async () => {
      signalEntered();
      await release;
    });
    // Force an expired lease as the first worker acquires its delivery transaction.
    let claimCommitted = false;
    const firstDb: SystemDb = {
      async transaction<T>(fn: (tx: Tx) => Promise<T>) {
        const result = await systemDb!.transaction(fn);
        if (!claimCommitted) {
          claimCommitted = true;
          await admin!.query('update public.email_outbox set next_attempt_at = now() where user_id = $1', [id]);
        }
        return result;
      },
    };
    const first = new EmailOutbox(firstDb, { send }).drain();
    try {
      await entered;
      await new EmailOutbox(systemDb!, { send }).drain();
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      releaseDelivery();
      await first;
    }
    expect(await state(id)).toMatchObject({ sent_at: expect.any(Date), params: {} });
  });

  it('reads the latest verified address before sending and fails an unverified or erased address', async () => {
    const changed = await fixture();
    const unverified = await fixture();
    const erased = await fixture();
    const replacement = `updated-${changed.id}@example.test`;
    await admin!.query('update public.users set email = $2 where id = $1', [changed.id, replacement]);
    await admin!.query('update public.users set email_verified_at = now() where id = $1', [changed.id]);
    await admin!.query('update public.users set email_verified_at = null where id = $1', [unverified.id]);
    await admin!.query('update public.users set email_verified_at = null where id = $1', [erased.id]);
    await admin!.query('update public.users set erased_at = now() where id = $1', [erased.id]);
    const send = vi.fn();
    await new EmailOutbox(systemDb!, { send }).drain();
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: replacement }), 'report_outcome');
    for (const { id } of [unverified, erased]) {
      expect(await state(id)).toMatchObject({ failed_at: expect.any(Date), last_error: 'no_address', to_email: null, params: {} });
    }
  });

  it('uses and wipes the captured deletion address after a successful delivery', async () => {
    const { id, address } = await fixture('account_deleted', {});
    await admin!.query('update public.users set email_verified_at = null where id = $1', [id]);
    await admin!.query('update public.users set erased_at = now() where id = $1', [id]);
    const send = vi.fn();
    await new EmailOutbox(systemDb!, { send }).drain();
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: address }), 'account_deleted');
    expect(await state(id)).toMatchObject({ to_email: null, sent_at: expect.any(Date) });
  });

  it('renders the dispute outcome from its code', async () => {
    await fixture('dispute_decided', { outcome: 'split', jobTitle: 'Fixture job' });
    const send = vi.fn();
    await new EmailOutbox(systemDb!, { send }).drain();
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      text: expect.stringContaining(en.emails.outcomes.dispute.split),
    }), 'dispute_decided');
  });

  it('claims at most twenty due rows', async () => {
    for (let index = 0; index < 21; index++) await fixture();
    const send = vi.fn();
    await new EmailOutbox(systemDb!, { send }).drain();
    expect(send).toHaveBeenCalledTimes(20);
  });
});
