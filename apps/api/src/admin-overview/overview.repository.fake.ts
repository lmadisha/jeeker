import type { JobStatus } from '@jeeker/shared';

import type { AdminOverviewRepository } from './overview.repository';

export class InMemoryAdminOverviewRepository implements AdminOverviewRepository {
  constructor(
    private readonly jobs: readonly { status: JobStatus }[] = [],
    private readonly disputes: readonly { status: 'open' | 'resolved' }[] = [],
    private readonly countPendingVerifications: () => Promise<number> = async () => 0,
    private readonly countOpenReports: () => Promise<number> = async () => 0,
  ) {}

  async countQueues() {
    return {
      jobsInReview: this.jobs.filter(({ status }) => status === 'in_review').length,
      openDisputes: this.disputes.filter(({ status }) => status === 'open').length,
      pendingVerifications: await this.countPendingVerifications(),
      openReports: await this.countOpenReports(),
    };
  }
}
