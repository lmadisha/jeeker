import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  can, JOB_REVIEW_REASON_MAX_LENGTH, type JobDecisionRequest, type JobDecisionResponse, type JobReviewQueueResponse,
} from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendError, sendJson } from '../http';
import { createMutationReplay } from '../mutate';
import type { AdminJobRepository, JobDecisionOutcome } from './job-review.repository';

const permission = 'admin.jobs.decide';
type Result = JobDecisionOutcome | 'forbidden';

function parseDecision(body: unknown): JobDecisionRequest | string {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'body';
  const { decision, reason, ...extra } = body as Record<string, unknown>;
  const unexpected = Object.keys(extra)[0];
  if (unexpected !== undefined) return unexpected;
  if (decision === 'release') return reason === undefined ? { decision } : 'reason';
  if (decision !== 'remove') return 'decision';
  const text = typeof reason === 'string' ? reason.trim() : '';
  return text && [...text].length <= JOB_REVIEW_REASON_MAX_LENGTH ? { decision, reason: text } : 'reason';
}

export function createAdminJobRoute(accounts: AccountService, review?: AdminJobRepository) {
  const replay = createMutationReplay<Result>((result) => result === 'open' || result === 'cancelled');

  return async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const forbidden = () => sendError(response, 403, 'forbidden', 'Your staff account may not do this.');
    if (!can(me, permission, {})) return forbidden();
    const match = path.match(/^\/v1\/admin\/jobs\/(?:(in-review)|([^/]+)\/decision)$/);
    if (!match) return sendError(response, 404, 'not_found', 'Not found.');
    const [, list, id] = match;
    const expected = list ? 'GET' : 'POST';
    if (request.method !== expected) {
      response.setHeader('Allow', expected);
      return sendError(response, 405, 'method_not_allowed', `Use ${expected} for this endpoint.`);
    }
    if (!review) return sendError(response, 503, 'jobs_unavailable', 'Job review is unavailable.');

    if (list) {
      const body: JobReviewQueueResponse = { jobs: await review.listInReview(me.id) };
      return sendJson(response, 200, body);
    }
    const missing = () => sendError(response, 404, 'not_found', 'Job not found.');
    if (!id || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return missing();
    // The conflict-of-interest rule: staff cannot act on a job they posted.
    const owner = await review.ownerOf(me.id, id);
    if (!owner) return missing();
    if (!can(me, permission, { ownerId: owner })) return forbidden();

    return replay(request, response, me.id, `job.decide:${id}`, (body) => {
      const input = parseDecision(body);
      if (typeof input === 'string') return { field: input };
      return { run: async () => (await review.decide(me.id, id, input)) };
    }, (result) => {
      if (result === 'not_found') return missing();
      if (result === 'already_decided') return sendError(response, 409, result, 'This job was already decided.');
      if (result === 'job_expired') return sendError(response, 409, result, 'This job has already started and cannot be released.');
      if (result === 'forbidden') return forbidden();
      const body: JobDecisionResponse = { job: { id, status: result } };
      return sendJson(response, 200, body);
    }, { requireKey: true });
  };
}
