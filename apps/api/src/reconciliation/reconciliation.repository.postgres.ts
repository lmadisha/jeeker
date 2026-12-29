import type { TransactionRange } from '@jeeker/payments';
import type { LedgerEntry, ReconciliationDifference, ReconciliationRun } from '@jeeker/shared';

import type { Db, SystemDb } from '../db';
import { ledgerMovements } from './compare';
import type { CompletedCheck, ReconciliationRepository } from './reconciliation.repository';

type RunRow = {
  date: string;
  periodFrom: Date;
  periodTo: Date;
  status: ReconciliationRun['status'];
  checked: number;
  differenceCount: number;
};

const latestOrder = 'order by period_to desc, finished_at desc, id desc limit 1';

export class PostgresReconciliationRepository implements ReconciliationRepository {
  constructor(private readonly db: Db, private readonly system: SystemDb) {}

  ledgerEntries({ from, to }: TransactionRange) {
    return this.system.transaction(async (tx) => {
      const { rows } = await tx.query<Omit<LedgerEntry, 'amount_cents'> & { amount_cents: string }>(`
        select id, booking_id, type, amount_cents, currency, at as created_at from (
          select l.id, l.booking_id::text as booking_id, l.type::text as type, l.amount_cents,
                 l.currency::text as currency, coalesce(r.updated_at, p.updated_at, l.created_at) as at
          from public.ledger_entries l
          left join public.booking_refunds r on l.type = 'refund' and r.booking_id = l.booking_id and r.status = 'sent'
          left join public.payouts p on l.type = 'release' and p.booking_id = l.booking_id and p.status = 'sent'
          where l.type in ('hold', 'refund', 'release')
          union all
          -- A payment that funded no booking is not in the ledger. The provider has the charge and, once sent, its refund.
          select u.id, u.reference, t.type, u.amount_cents, u.currency,
                 case when t.type = 'refund' and u.status = 'sent' then u.updated_at else u.created_at end
          from public.unmatched_charges u cross join (values ('hold'), ('refund')) as t(type)
        ) m
        where at >= $1 and at < $2
        order by at, id
      `, [from, to]);
      return ledgerMovements(rows.map((row) => ({ ...row, amount_cents: Number(row.amount_cents) })));
    });
  }

  replace({ period, status, checked, differences, startedAt, finishedAt }: CompletedCheck) {
    return this.system.transaction(async (tx) => {
      const { rows: [run] } = await tx.query<{ id: string }>(`
        insert into public.reconciliation_runs as run
          (period_from, period_to, started_at, finished_at, status, checked_count, difference_count)
        values ($1, $2, $3, $4, $5, $6, $7)
        on conflict (period_from, period_to) do update
          set started_at = excluded.started_at, finished_at = excluded.finished_at,
              status = excluded.status, checked_count = excluded.checked_count,
              difference_count = excluded.difference_count
          where run.started_at <= excluded.started_at
            and (excluded.status <> 'failed' or run.status = 'failed')
        returning id
      `, [period.from, period.to, startedAt, finishedAt, status, checked, differences.length]);
      if (!run) return; // A later check, or a good result, already exists for this period.
      await tx.query('delete from public.reconciliation_differences where run_id = $1', [run.id]);
      if (differences.length === 0) return;
      await tx.query(`
        insert into public.reconciliation_differences
          (run_id, kind, reference, ledger_cents, provider_cents, currency)
        select $1, item.kind, item.reference, item."ledgerCents", item."providerCents", item.currency
        from jsonb_to_recordset($2::jsonb) as item
          (kind text, reference text, "ledgerCents" bigint, "providerCents" bigint, currency text)
      `, [run.id, JSON.stringify(differences)]);
    });
  }

  latestAlert(actorId: string) {
    return this.db.asUser(actorId, async (tx) => {
      const { rows: [alert] } = await tx.query<Pick<RunRow, 'date' | 'status' | 'differenceCount'>>(`
        select (period_from at time zone 'UTC')::date::text as date, status,
               difference_count as "differenceCount"
        from public.reconciliation_runs ${latestOrder}
      `);
      return alert ?? null;
    });
  }

  latest(actorId: string) {
    return this.db.asUser(actorId, async (tx) => {
      const { rows: [row] } = await tx.query<RunRow & { differences: ReconciliationDifference[] }>(`
        with latest as (select * from public.reconciliation_runs ${latestOrder})
        select (run.period_from at time zone 'UTC')::date::text as date,
               run.period_from as "periodFrom", run.period_to as "periodTo",
               run.status, run.checked_count as checked, run.difference_count as "differenceCount",
               coalesce((
                 select jsonb_agg(jsonb_build_object(
                   'id', d.id, 'kind', d.kind, 'reference', d.reference,
                   'ledgerCents', d.ledger_cents, 'providerCents', d.provider_cents, 'currency', d.currency
                 ) order by d.reference, d.kind, d.id)
                 from public.reconciliation_differences d where d.run_id = run.id
               ), '[]'::jsonb) as differences
        from latest run
      `);
      if (!row) return { run: null, differences: [] };
      const { differences, periodFrom, periodTo, ...run } = row;
      return { run: { ...run, periodFrom: periodFrom.toISOString(), periodTo: periodTo.toISOString() }, differences };
    });
  }
}
