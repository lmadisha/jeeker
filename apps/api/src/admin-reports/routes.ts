import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  can, REPORT_NOTE_MAX_LENGTH, type ReportDecisionRequest, type ReportDecisionResponse, type ReportQueueResponse,
} from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendError, sendJson } from '../http';
import { createMutationReplay, invalid } from '../mutate';
import type { AdminReportRepository, ReportDecisionOutcome } from './report-review.repository';

const permission = 'admin.reports.decide';

function parseDecision(body: unknown): ReportDecisionRequest | string {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'body';
  const { decision, note, ...extra } = body as Record<string, unknown>;
  const unexpected = Object.keys(extra)[0];
  if (unexpected !== undefined) return unexpected;
  if (decision !== 'action' && decision !== 'dismiss') return 'decision';
  if (note === undefined) return { decision };
  const text = typeof note === 'string' ? note.trim() : '';
  return text && [...text].length <= REPORT_NOTE_MAX_LENGTH ? { decision, note: text } : 'note';
}

/** A-06: the open reports queue and the decision on each (admin.reports.decide). */
export function createAdminReportRoute(accounts: AccountService, reports?: AdminReportRepository) {
  const replay = createMutationReplay<ReportDecisionOutcome>((result) => result === 'actioned' || result === 'dismissed');

  return async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const forbidden = (message = 'Your staff account may not do this.') => sendError(response, 403, 'forbidden', message);
    if (!can(me, permission, {})) return forbidden();
    const match = path.match(/^\/v1\/admin\/reports(?:\/([^/]+)\/decision)?$/);
    if (!match) return sendError(response, 404, 'not_found', 'Not found.');
    const id = match[1];
    const expected = id ? 'POST' : 'GET';
    if (request.method !== expected) {
      response.setHeader('Allow', expected);
      return sendError(response, 405, 'method_not_allowed', `Use ${expected} for this endpoint.`);
    }
    if (!reports) return sendError(response, 503, 'reports_unavailable', 'Report review is unavailable.');

    if (!id) {
      const body: ReportQueueResponse = { reports: await reports.listOpen(me.id) };
      return sendJson(response, 200, body);
    }
    const missing = () => sendError(response, 404, 'not_found', 'Report not found.');
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return missing();

    return replay(request, response, me.id, `report.decide:${id}`, (body) => {
      const input = parseDecision(body);
      if (typeof input === 'string') return { field: input };
      return { run: () => reports.decide(me.id, id, input) };
    }, (result) => {
      if (result === 'not_found') return missing();
      if (result === 'already_decided') return sendError(response, 409, result, 'This report was already decided.');
      if (result === 'invalid') return invalid(response, 'decision');
      if (result === 'forbidden') return forbidden('You cannot decide a report that involves you.');
      const body: ReportDecisionResponse = { report: { id, status: result } };
      return sendJson(response, 200, body);
    }, { requireKey: true });
  };
}
