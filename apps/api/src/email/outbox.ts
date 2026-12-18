import en from '../../../../packages/i18n/src/en.json';
import type { EmailAdapter } from '../adapters/email';
import type { SystemDb } from '../db';
import { renderEmail, type EmailKind } from './templates';

const RETRY_MINUTES = [1, 5, 30, 120] as const;
const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;

interface DrainCounts {
  sent: number;
  failed: number;
}

interface Claim {
  id: string;
  attempts: number;
}

interface Delivery {
  kind: Exclude<EmailKind, 'email_code' | 'info'>;
  params: { jobTitle: string; cents: number; currency: string; outcome: string };
  to_email: string | null;
}

function outcomeText(kind: Delivery['kind'], code: string) {
  const outcomes = en.emails.outcomes;
  if (kind === 'dispute_decided' && (code === 'release' || code === 'refund' || code === 'split')) {
    return outcomes.dispute[code];
  }
  if (kind === 'report_outcome' && (code === 'actioned' || code === 'closed')) {
    return outcomes.report[code];
  }
  throw new Error('Invalid email outcome');
}

export class EmailOutbox {
  private inFlight?: Promise<DrainCounts>;
  private runAgain = false;

  constructor(
    private readonly systemDb: SystemDb,
    private readonly adapter: EmailAdapter,
    private readonly publicUrl?: string,
  ) {}

  start() {
    const timer = setInterval(this.kick, 30_000).unref();
    this.kick();
    return () => clearInterval(timer);
  }

  kick = (keepAlive?: (work: Promise<void>) => void) => {
    if (this.inFlight) this.runAgain = true;
    const work = this.drain().then(
      () => undefined,
      () => console.error('email_outbox_drain_failed'),
    );
    keepAlive?.(work);
  };

  drain(): Promise<DrainCounts> {
    return this.inFlight ??= this.drainPending();
  }

  private async drainPending(): Promise<DrainCounts> {
    const counts = { sent: 0, failed: 0 };
    try {
      do {
        this.runAgain = false;
        try {
          await this.drainBatch(counts);
        } catch (error) {
          if (!this.runAgain) throw error;
          console.error('email_outbox_drain_failed');
        }
      } while (this.runAgain);
      return counts;
    } finally {
      this.inFlight = undefined;
    }
  }

  private async drainBatch(counts: DrainCounts) {
    for (let index = 0; index < 20; index++) {
      const claim = await this.systemDb.transaction(async (tx) => {
        const { rows } = await tx.query<Claim & { failed_at: Date | null }>(
          `with due as (
             select id from public.email_outbox
             where sent_at is null and failed_at is null and next_attempt_at <= now()
             order by next_attempt_at, id limit 1 for update skip locked
           )
           update public.email_outbox e
           set attempts = least(e.attempts + 1, $1),
               next_attempt_at = now() + interval '5 minutes',
               failed_at = case when e.attempts = $1 then now() end,
               last_error = case when e.attempts = $1 then 'delivery_failed' else e.last_error end
           from due where e.id = due.id
           returning e.id, e.attempts, e.failed_at`,
          [MAX_ATTEMPTS],
        );
        return rows[0];
      });
      if (!claim) break;

      try {
        const outcome = claim.failed_at === null ? await this.deliver(claim) : 'failed';
        if (outcome) counts[outcome]++;
      } catch {
        // An interrupted attempt becomes eligible again when its claim expires.
        console.error('email_outbox_attempt_failed', claim.id);
      }
    }
  }

  private async deliver({ id, attempts }: Claim) {
    return this.systemDb.transaction(async (tx) => {
      // The claim has committed. Hold this row only during its own delivery so even an
      // elapsed lease cannot let a second worker send while the adapter is still active.
      const { rows: [row] } = await tx.query<Delivery>(
        `select e.kind, e.params, case when e.kind = 'account_deleted' then e.to_email else u.email end as to_email
         from public.email_outbox e
         left join public.users u on u.id = e.user_id and u.email_verified_at is not null and u.erased_at is null
         where e.id = $1 and e.attempts = $2 and e.sent_at is null and e.failed_at is null
         for update of e skip locked`,
        [id, attempts],
      );
      if (!row) return;

      let error: 'no_address' | 'delivery_failed' | null = null;
      if (!row.to_email) {
        error = 'no_address';
      } else {
        try {
          const params = row.kind === 'dispute_decided' || row.kind === 'report_outcome'
            ? { ...row.params, outcome: outcomeText(row.kind, row.params.outcome) }
            : row.params;
          await this.adapter.send({ to: row.to_email, ...renderEmail(row.kind, { ...params, publicUrl: this.publicUrl }) }, row.kind);
        } catch {
          error = 'delivery_failed';
        }
      }

      const delay = error === 'delivery_failed' ? RETRY_MINUTES[attempts - 1] : undefined;
      await tx.query(
        `update public.email_outbox
         set last_error = $2::text,
             sent_at = case when $2 is null then clock_timestamp() end,
             failed_at = case when $2 is not null and $3::integer is null then clock_timestamp() end,
             next_attempt_at = coalesce(clock_timestamp() + $3 * interval '1 minute', next_attempt_at)
         where id = $1`,
        [id, error, delay ?? null],
      );
      if (!error) return 'sent';
      if (delay === undefined) return 'failed';
    });
  }
}

export function createEmailOutbox(db: SystemDb | undefined, adapter: EmailAdapter | undefined, publicUrl?: string) {
  return db && adapter ? new EmailOutbox(db, adapter, publicUrl) : undefined;
}
