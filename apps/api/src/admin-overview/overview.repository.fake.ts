import type { JobStatus } from '@jeeker/shared';

import type { AdminOverviewRepository } from './overview.repository';

export class InMemoryAdminOverviewRepository implements AdminOverviewRepository {
  constructor(
    private readonly jobs: readonly { status: JobStatus }[] = [],
    private readonly disputes: readonly { status: 'open' | 'resolved' }[] = [],
  ) {}

  async countQueues() {
    return {
      jobsInReview: this.jobs.filter(({ status }) => status === 'in_review').length,
      openDisputes: this.disputes.filter(({ status }) => status === 'open').length,
    };
  }
}
