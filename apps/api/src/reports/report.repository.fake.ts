import { randomUUID } from 'node:crypto';

import type { CreateReportInput, OpenReport } from '@jeeker/shared';

import type { UserRepository } from '../accounts/user.repository';
import type { InMemoryJobRepository } from '../jobs/job.repository.fake';
import type { CreateReportResult, ReportRepository } from './report.repository';

export type FakeReport = CreateReportInput & {
  id: string;
  status: 'open' | 'actioned' | 'dismissed';
  reporterId: string;
  createdAt: string;
  decidedBy?: string;
};

export class InMemoryReportRepository implements ReportRepository {
  readonly reports: FakeReport[] = [];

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
    const existing = this.reports.find((report) => report.status === 'open'
      && report.reporterId === reporterId && report.targetType === targetType && report.targetId === targetId);
    if (existing) return { created: false, report: { id: existing.id, status: 'open' } };
    const report = { id: randomUUID(), status: 'open' } as const satisfies OpenReport;
    this.reports.push({ ...input, ...report, reporterId, createdAt: new Date().toISOString() });
    return { created: true, report };
  }
}
