import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, parseReportTarget, REPORT_DETAILS_MAX_CHARS, REPORT_REASONS } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendError, sendJson } from '../http';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import type { CreateReportResult, ReportRepository } from './report.repository';

export function createReportRoutes(accounts: AccountService, reports?: ReportRepository) {
  const replay = createMutationReplay<CreateReportResult>((result) => typeof result === 'object');

  return async function create(request: IncomingMessage, response: ServerResponse) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'reports.create', { ownerId: me.id })) {
      return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission: 'reports.create', level_required: 1,
      });
    }
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    if (!reports) return sendError(response, 503, 'reports_unavailable', 'Reports are unavailable.');

    response.setHeader('Cache-Control', 'no-store');
    return replay(request, response, me.id, 'reports.create', (body) => {
      if (!body || typeof body !== 'object' || Array.isArray(body)) return { field: 'body' };
      const { targetType, targetId, reason, details, ...extra } = body as Record<string, unknown>;
      const unexpected = Object.keys(extra)[0];
      if (unexpected !== undefined) return { field: unexpected };
      if (targetType !== 'user' && targetType !== 'job') return { field: 'targetType' };
      const target = parseReportTarget(targetType, targetId);
      if (!target) return { field: 'targetId' };
      const validReason = REPORT_REASONS.find((value) => value === reason);
      if (!validReason) return { field: 'reason' };
      if (details !== undefined && (typeof details !== 'string' || [...details].length > REPORT_DETAILS_MAX_CHARS
        || /[\u0000\uD800-\uDFFF]/u.test(details))) return { field: 'details' };
      const note = details?.trim();
      if (validReason === 'other' && !note) return { field: 'details' };
      return { run: () => reports.create(me.id, { ...target, reason: validReason, details: note || undefined }) };
    }, (result) => {
      if (result === 'not_found') return sendError(response, 404, result, 'Report target not found.');
      if (result === 'cannot_report_self') return sendError(response, 422, result, 'You cannot report yourself or your own job.');
      sendJson(response, result.created ? 201 : 200, { report: result.report });
    }, { requireKey: true });
  };
}
