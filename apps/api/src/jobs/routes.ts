import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, type Job } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { readJson, sendError, sendJson } from '../http';
import { parseJobInput } from './job.input';
import type { JobService } from './job.service';

export interface JobDeps {
  accounts: AccountService;
  jobs: JobService;
  /** Clock in ms, so tests can pin today. */
  now?: () => number;
}

interface Stored {
  fingerprint: string;
  job: Promise<Job | 'unknown_category'>;
}

const denied = (response: ServerResponse, permission: string, levelRequired: number) =>
  sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
    permission,
    level_required: levelRequired,
  });

/** GET /v1/categories and POST /v1/jobs. Nothing here logs a job, its address or its description. */
export function createJobRoutes({ accounts, jobs, now = Date.now }: JobDeps) {
  // ponytail: in-memory, per process, like the account replays. Move to a table before a second API instance.
  const replays = new Map<string, Stored>();

  async function user(request: IncomingMessage, response: ServerResponse) {
    const found = await signedIn(request, response, { service: accounts });
    if (found && !jobs.available) return void sendError(response, 503, 'jobs_unavailable', 'Jobs are unavailable.');
    return found || undefined;
  }

  async function categories(request: IncomingMessage, response: ServerResponse) {
    const me = await user(request, response);
    if (!me) return;
    // docs/permissions.md has no permission for reading categories. As for GET /v1/me, any signed-in
    // user may: account.manage (read) on their own account. See docs/decisions.md.
    if (!can(me, 'account.manage', { ownerId: me.id }, 'read')) return denied(response, 'account.manage', 1);
    sendJson(response, 200, { categories: await jobs.categories(me.id) });
  }

  async function post(request: IncomingMessage, response: ServerResponse) {
    const me = await user(request, response);
    if (!me) return;
    if (!can(me, 'jobs.post', { ownerId: me.id })) return denied(response, 'jobs.post', 2);

    const body = await readJson(request);
    const key = request.headers['idempotency-key'];
    const replayId = typeof key === 'string' && key ? `${me.id}:${key}` : null;
    // Hashed so the replay store never holds an address in the clear.
    const fingerprint = createHash('sha256').update(JSON.stringify(body ?? null)).digest('hex');
    // Never echo the submitted value.
    const invalid = (field: string) =>
      sendError(response, 422, 'validation_failed', 'Check the details and try again.', { field });
    const earlier = replayId ? replays.get(replayId) : undefined;
    if (earlier) {
      if (earlier.fingerprint !== fingerprint) {
        return sendError(response, 409, 'idempotency_conflict', 'This key was already used with a different request.');
      }
      // May still be in flight: a double tap waits for the first request instead of posting twice.
      const job = await earlier.job;
      if (job === 'unknown_category') return invalid('category_id');
      response.setHeader('Idempotency-Replayed', 'true');
      return sendJson(response, 201, job);
    }

    const parsed = parseJobInput(body, now());
    if ('field' in parsed) return invalid(parsed.field);

    // Stored before the await, so a concurrent retry with the same key finds it.
    const pending = jobs.post(me.id, parsed.input);
    if (replayId) replays.set(replayId, { fingerprint, job: pending });
    let job: Awaited<typeof pending>;
    try {
      job = await pending;
    } catch (error) {
      if (replayId) replays.delete(replayId);
      throw error;
    }
    if (job === 'unknown_category') {
      if (replayId) replays.delete(replayId);
      return invalid('category_id');
    }
    sendJson(response, 201, job);
  }

  return { categories, post };
}
