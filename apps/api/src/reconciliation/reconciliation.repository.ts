import type { TransactionRange } from '@jeeker/payments';
import type { LatestReconciliationResponse, ReconciliationAlert, ReconciliationRun } from '@jeeker/shared';

import type { Difference, Movement } from './compare';

export interface CompletedCheck {
  period: TransactionRange;
  startedAt: string;
  finishedAt: string;
  status: ReconciliationRun['status'];
  checked: number;
  differences: Difference[];
}

export interface ReconciliationRepository {
  ledgerEntries(period: TransactionRange): Promise<Movement[]>;
  replace(check: CompletedCheck): Promise<void>;
  latestAlert(actorId: string): Promise<ReconciliationAlert | null>;
  latest(actorId: string): Promise<LatestReconciliationResponse>;
}
