import type { AdminOverviewResponse } from '@jeeker/shared';

export interface AdminOverviewRepository {
  countQueues(actorId: string): Promise<AdminOverviewResponse['queues']>;
}
