import type { ReportDecisionRequest, ReportQueueItem, ReportReason } from '@jeeker/shared';

import type { Db } from '../db';
import type { AdminReportRepository, ReportDecisionOutcome } from './report-review.repository';

interface QueueRow {
  id: string;
  reason: ReportReason;
  details: string | null;
  created_at: Date;
  reporter_first_name: string | null;
  target_user_id: string | null;
  target_user_first_name: string | null;
  target_job_id: string | null;
  target_job_title: string | null;
  open_for_target: string;
}

const failures: Record<string, ReportDecisionOutcome> = {
  '42501': 'forbidden', JK001: 'forbidden', P0002: 'not_found', JK003: 'already_decided', '22023': 'invalid',
};

export class PostgresAdminReportRepository implements AdminReportRepository {
  constructor(private readonly db: Db) {}

  listOpen(actorId: string) {
    return this.db.asUser(actorId, async (tx) => {
      const { rows } = await tx.query<QueueRow>('select * from public.admin_open_reports()');
      return rows.map((row): ReportQueueItem => ({
        id: row.id, reason: row.reason, details: row.details, reporterFirstName: row.reporter_first_name,
        target: row.target_job_id
          ? { type: 'job', id: row.target_job_id, title: row.target_job_title ?? '' }
          : { type: 'user', id: row.target_user_id!, firstName: row.target_user_first_name },
        openForTarget: Number(row.open_for_target), createdAt: row.created_at.toISOString(),
      }));
    });
  }

  async decide(actorId: string, id: string, input: ReportDecisionRequest) {
    try {
      return await this.db.asUser(actorId, async (tx): Promise<ReportDecisionOutcome> => {
        const { rows: [row] } = await tx.query<{ status: 'actioned' | 'dismissed' }>(
          'select public.decide_report($1, $2, $3) as status', [id, input.decision, input.note ?? null],
        );
        return row!.status;
      });
    } catch (error) {
      const outcome = failures[(error as { code?: string }).code ?? ''];
      if (outcome) return outcome;
      throw error;
    }
  }
}
