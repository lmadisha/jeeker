import { randomUUID } from 'node:crypto';

import type { TransactionRange } from '@jeeker/payments';
import type { ReconciliationDifference, ReconciliationRun } from '@jeeker/shared';

import type { InMemoryLedgerRepository } from '../ledger/ledger.repository.fake';
import { ledgerMovements } from './compare';
import type { CompletedCheck, ReconciliationRepository } from './reconciliation.repository';

export class InMemoryReconciliationRepository implements ReconciliationRepository {
  private readonly runs = new Map<string, {
    run: ReconciliationRun;
    startedAt: string;
    finishedAt: string;
    differences: ReconciliationDifference[];
  }>();

  constructor(private readonly ledger: InMemoryLedgerRepository) {}

  async ledgerEntries({ from, to }: TransactionRange) {
    return ledgerMovements(this.ledger.entriesInPeriod(from, to));
  }

  async replace({ period, status, checked, differences, startedAt, finishedAt }: CompletedCheck) {
    const key = JSON.stringify([period.from, period.to]);
    const previous = this.runs.get(key);
    if (previous && (previous.startedAt > startedAt || (status === 'failed' && previous.run.status !== 'failed'))) return;
    this.runs.set(key, {
      run: {
        periodFrom: period.from, periodTo: period.to, date: period.from.slice(0, 10),
        status, checked, differenceCount: differences.length,
      },
      startedAt,
      finishedAt,
      differences: differences.map((difference) => ({ ...difference, id: randomUUID() })),
    });
  }

  async latestAlert() {
    const { run } = await this.latest();
    return run && { date: run.date, status: run.status, differenceCount: run.differenceCount };
  }

  async latest() {
    const latest = [...this.runs.values()].sort(
      (a, b) => b.run.periodTo.localeCompare(a.run.periodTo) || b.finishedAt.localeCompare(a.finishedAt),
    )[0];
    return {
      run: latest ? { ...latest.run } : null,
      differences: latest?.differences.map((difference) => ({ ...difference })) ?? [],
    };
  }
}
