import { randomUUID } from 'node:crypto';

import { REPORT_NOTE_MAX_LENGTH, type ReportDecisionRequest, type ReportQueueItem } from '@jeeker/shared';

import type { UserRepository } from '../accounts/user.repository';
import type { FakeAuditRow } from '../admin-audit/audit.repository.fake';
import type { InMemoryJobRepository } from '../jobs/job.repository.fake';
import type { InMemoryReportRepository } from '../reports/report.repository.fake';
import type { AdminReportRepository, ReportDecisionOutcome } from './report-review.repository';

export class InMemoryAdminReportRepository implements AdminReportRepository {
  readonly audit: FakeAuditRow[] = [];

  constructor(
    private readonly reports: Pick<InMemoryReportRepository, 'reports'>,
    private readonly users: Pick<UserRepository, 'findById'>,
    private readonly jobs: Pick<InMemoryJobRepository, 'jobs'>,
  ) {}

  /** Who a report is about, as a user id: the reported user, or the client who posted the reported job. */
  private involves(actorId: string, report: InMemoryReportRepository['reports'][number]) {
    return report.reporterId === actorId || report.targetId === actorId
      || this.jobs.jobs.find((job) => job.id === report.targetId)?.client_id === actorId;
  }

  async countOpen() {
    return this.reports.reports.filter(({ status }) => status === 'open').length;
  }

  async listOpen(actorId: string) {
    const open = this.reports.reports.filter(({ status }) => status === 'open');
    const items: ReportQueueItem[] = [];
    for (const report of [...open].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      if (this.involves(actorId, report)) continue;
      items.push({
        id: report.id, reason: report.reason, details: report.details ?? null,
        reporterFirstName: (await this.users.findById(report.reporterId))?.firstName ?? null,
        target: report.targetType === 'job'
          ? { type: 'job', id: report.targetId, title: this.jobs.jobs.find((job) => job.id === report.targetId)?.title ?? '' }
          : { type: 'user', id: report.targetId, firstName: (await this.users.findById(report.targetId))?.firstName ?? null },
        openForTarget: open.filter(({ targetType, targetId }) => targetType === report.targetType && targetId === report.targetId).length,
        createdAt: report.createdAt,
      });
    }
    return items;
  }

  async decide(actorId: string, id: string, input: ReportDecisionRequest): Promise<ReportDecisionOutcome> {
    const report = this.reports.reports.find((candidate) => candidate.id === id);
    if (!report) return 'not_found';
    if (this.involves(actorId, report)) return 'forbidden';
    const outcome = input.decision === 'action' ? 'actioned' : 'dismissed';
    if (report.status !== 'open') return report.status === outcome && report.decidedBy === actorId ? outcome : 'already_decided';
    const note = input.note?.trim() || undefined;
    if (note && [...note].length > REPORT_NOTE_MAX_LENGTH) throw new Error('Note too long');
    report.status = outcome;
    report.decidedBy = actorId;
    this.audit.push({
      id: randomUUID(), createdAt: new Date().toISOString(), actorId, action: `report.${input.decision}`,
      targetType: 'report', targetId: id, details: note ? { reason: note } : {},
    });
    return outcome;
  }
}
