import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  can, JOB_REVIEW_REASON_MAX_LENGTH, type JobDecisionRequest, type JobDecisionResponse,
  type JobReviewDetailResponse, type JobReviewQueueResponse,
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
  const { decision, reason, expectedStatus, ...extra } = body as Record<string, unknown>;
  if (expectedStatus !== undefined && (decision !== 'remove' || expectedStatus !== 'open')) return 'expectedStatus';
  const unexpected = Object.keys(extra)[0];
  if (unexpected !== undefined) return unexpected;
  if (decision === 'release') return reason === undefined ? { decision } : 'reason';
  if (decision !== 'remove') return 'decision';
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (!text || [...text].length > JOB_REVIEW_REASON_MAX_LENGTH) return 'reason';
  return { decision, reason: text, ...(expectedStatus === 'open' && { expectedStatus }) };
}

export function createAdminJobRoute(accounts: AccountService, review?: AdminJobRepository) {
  const replay = createMutationReplay<Result>((result) => result === 'open' || result === 'cancelled');

  return async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const forbidden = () => sendError(response, 403, 'forbidden', 'Your staff account may not do this.');
    if (!can(me, permission, {})) return forbidden();
    const match = path.match(/^\/v1\/admin\/jobs\/(?:(in-review)|([^/]+)(\/decision)?)$/);
    if (!match) return sendError(response, 404, 'not_found', 'Not found.');
    const [, list, rawId, decision] = match;
    const expected = decision ? 'POST' : 'GET';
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
    if (!rawId || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(rawId)) return missing();
    const id = rawId.toLowerCase();
    // The conflict-of-interest rule: staff cannot act on a job they posted.
    const owner = await review.ownerOf(me.id, id);
    if (!owner) return missing();
    if (!can(me, permission, { ownerId: owner })) return forbidden();

    if (!decision) {
      const job = await review.find(me.id, id);
      if (!job) return missing();
      const body: JobReviewDetailResponse = { job };
      return sendJson(response, 200, body);
    }

    return replay(request, response, me.id, `job.decide:${id}`, (body) => {
      const input = parseDecision(body);
      if (typeof input === 'string') return { field: input };
      return { run: async () => (await review.decide(me.id, id, input)) };
    }, (result) => {
      if (result === 'not_found') return missing();
      if (result === 'already_decided') return sendError(response, 409, result, 'This job was already decided.');
      if (result === 'job_not_open') return sendError(response, 409, result, 'This job is not open, or it has a live booking.');
      if (result === 'job_expired') return sendError(response, 409, result, 'This job has already started and cannot be released.');
      if (result === 'forbidden') return forbidden();
      const body: JobDecisionResponse = { job: { id, status: result } };
      return sendJson(response, 200, body);
    }, { requireKey: true });
  };
}
