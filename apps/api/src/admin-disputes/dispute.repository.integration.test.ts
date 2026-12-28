import { readFileSync } from 'node:fs';

import { expect, test } from 'vitest';

import { hasTestDatabase, testDatabase } from '../testing/database';
import { PostgresAdminDisputeRepository } from './dispute.repository.postgres';

test.skipIf(!hasTestDatabase).each([
  ['release', 'funded-job-booking', { decision: 'release' }, 'completed', 0, 10000, 1500],
  ['refund', 'cancel-job-booking', { decision: 'refund' }, 'refunded', 11500, 0, 0],
  ['split', 'suspended-booking', { decision: 'split', workerCents: 3501 }, 'refunded', 6499, 3501, 1500],
] as const)('%s balances the ledger, records the decision and queues the right amounts', async (_decision, label, input, status, refund, worker, fee) => {
  const { client, db } = testDatabase();
  await client.connect();
  try {
    await client.query('begin');
    await client.query(readFileSync(new URL('../../../../database/tests/core_access_fixture.sql', import.meta.url), 'utf8'));
    await client.query(`
      insert into public.disputes (booking_id, raised_by, reason)
      select id, client_id, 'Work needs review' from public.bookings
      where id = md5($1)::uuid
    `, [label]);
    await client.query(`
      insert into public.messages (application_id, sender_id, body)
      select application_id, worker_id, 'The front lawn was cut.' from public.bookings
      where id = md5('funded-job-booking')::uuid
    `);
    const repo = new PostgresAdminDisputeRepository(db);
    const { rows: [actor] } = await client.query<{ id: string }>("select md5('finance')::uuid as id");
    const { rows: [dispute] } = await client.query<{ id: string }>(
      'select id from public.disputes where booking_id = md5($1)::uuid', [label],
    );
    const id = dispute!.id;
    if (input.decision === 'release') {
      expect(await repo.detail(actor!.id, id)).toMatchObject({
        messages: [{ sender: 'worker', body: 'The front lawn was cut.' }],
        booking: { clientFirstName: 'client', workerFirstName: 'worker' },
      });
    }
    const result = await repo.resolve(actor!.id, id, input);
    expect(result).toMatchObject({ resolution: {
      decision: input.decision, bookingStatus: status, clientRefundCents: refund,
      workerPayoutCents: worker, platformFeeCents: fee,
    } });
    const { rows } = await client.query(`
      select d.status::text as dispute_status, b.status::text as booking_status, d.decided_by, (d.decided_at is not null) as has_decided_at,
        p.amount_cents::int as payout, r.amount_cents::int as refund,
        (select sum(case when type = 'hold' then amount_cents else -amount_cents end)::int
           from public.ledger_entries where booking_id = b.id) as balance,
        a.actor_id, a.details
      from public.disputes d join public.bookings b on b.id = d.booking_id
      join public.audit_log a on a.action = 'dispute.resolve' and a.target_type = 'dispute' and a.target_id = d.id
      left join public.payouts p on p.booking_id = b.id
      left join public.booking_refunds r on r.booking_id = b.id
      where d.id = $1
    `, [id]);
    expect(rows).toEqual([{
      dispute_status: 'resolved', booking_status: status, decided_by: actor!.id,
      payout: worker || null, refund: refund || null, balance: 0, has_decided_at: true,
      actor_id: actor!.id, details: { decision: input.decision, currency: 'ZAR',
        clientRefundCents: refund, workerPayoutCents: worker, platformFeeCents: fee },
    }]);
    expect(((await repo.list(actor!.id)) as { id: string }[]).filter((item) => item.id === id)).toEqual([]);
  } finally {
    await client.query('rollback');
    await client.end();
  }
});
