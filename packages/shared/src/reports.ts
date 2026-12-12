import type { REPORT_REASONS } from './constants';

export type ReportTargetType = 'user' | 'job';
export type ReportReason = (typeof REPORT_REASONS)[number];

export interface ReportTarget {
  targetType: ReportTargetType;
  targetId: string;
}

export interface CreateReportInput extends ReportTarget {
  reason: ReportReason;
  details?: string;
}

export interface OpenReport {
  id: string;
  status: 'open';
}

export function parseReportTarget(targetType: unknown, targetId: unknown): ReportTarget | undefined {
  if ((targetType === 'user' || targetType === 'job') && typeof targetId === 'string'
    && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(targetId)) {
    return { targetType, targetId: targetId.toLowerCase() };
  }
}
