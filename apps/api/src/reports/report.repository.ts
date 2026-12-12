import type { CreateReportInput, OpenReport } from '@jeeker/shared';

export type CreateReportResult =
  | { created: boolean; report: OpenReport }
  | 'not_found'
  | 'cannot_report_self';

export interface ReportRepository {
  create(reporterId: string, input: CreateReportInput): Promise<CreateReportResult>;
}
