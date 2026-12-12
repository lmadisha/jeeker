import type { CreateReportInput, OpenReport } from '@jeeker/shared';

import { DbError, type Db } from '../db';
import type { CreateReportResult, ReportRepository } from './report.repository';

export class PostgresReportRepository implements ReportRepository {
  constructor(private readonly db: Db) {}

  async create(reporterId: string, input: CreateReportInput): Promise<CreateReportResult> {
    const { targetType, targetId, reason, details } = input;
    try {
      return await this.db.asUser<CreateReportResult>(reporterId, async (tx) => {
        const { rows: [target] } = await tx.query<{ own: boolean | null }>(
          targetType === 'user'
            ? 'select id = $2 as own from public.users where id = $1'
            : 'select public.report_job_is_own($1) as own',
          targetType === 'user' ? [targetId, reporterId] : [targetId],
        );
        if (target?.own == null) return 'not_found';
        if (target.own) return 'cannot_report_self';

        const keys = [reporterId, targetType === 'user' ? targetId : null, targetType === 'job' ? targetId : null];
        const { rows: [inserted] } = await tx.query<OpenReport>(
          `insert into public.reports (reporter_id, target_user_id, target_job_id, reason, details)
           values ($1, $2, $3, $4, $5)
           on conflict (reporter_id, target_user_id, target_job_id) where status = 'open' do nothing
           returning id, status`,
          [...keys, reason, details ?? null],
        );
        if (inserted) return { created: true, report: inserted };

        // A separate statement sees the committed winner of a concurrent insert.
        const { rows: [existing] } = await tx.query<OpenReport>(
          `select id, status from public.reports where status = 'open' and reporter_id = $1
           and target_user_id is not distinct from $2::uuid and target_job_id is not distinct from $3::uuid`,
          keys,
        );
        if (!existing) throw new Error('Conflicting open report disappeared');
        return { created: false, report: existing };
      });
    } catch (error) {
      if (error instanceof DbError && error.code === '23503'
        && (error.constraint === 'reports_target_user_id_fkey' || error.constraint === 'reports_target_job_id_fkey')) {
        return 'not_found';
      }
      throw error;
    }
  }
}
