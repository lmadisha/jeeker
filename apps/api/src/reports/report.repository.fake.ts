import { randomUUID } from 'node:crypto';

import type { CreateReportInput, OpenReport } from '@jeeker/shared';

import type { UserRepository } from '../accounts/user.repository';
import type { InMemoryJobRepository } from '../jobs/job.repository.fake';
import type { CreateReportResult, ReportRepository } from './report.repository';

export class InMemoryReportRepository implements ReportRepository {
  private readonly reports = new Map<string, OpenReport & CreateReportInput>();

  constructor(
    private readonly users: Pick<UserRepository, 'findById'>,
    private readonly jobs: Pick<InMemoryJobRepository, 'jobs'>,
  ) {}

  async create(reporterId: string, input: CreateReportInput): Promise<CreateReportResult> {
    const { targetType, targetId } = input;
    const owner = targetType === 'user'
      ? (await this.users.findById(targetId))?.id
      : this.jobs.jobs.find((job) => job.id === targetId)?.client_id;
    if (!owner) return 'not_found';
    if (owner === reporterId) return 'cannot_report_self';
    const key = JSON.stringify([reporterId, targetType, targetId]);
    const existing = this.reports.get(key);
    if (existing) return { created: false, report: { id: existing.id, status: existing.status } };
    const report = { id: randomUUID(), status: 'open' } as const;
    this.reports.set(key, { ...input, ...report });
    return { created: true, report };
  }
}
