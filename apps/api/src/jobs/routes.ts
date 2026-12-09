import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, PROFILE_PHOTO_READ_TTL_SECONDS, type JobApplicant } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import type { StorageAdapter } from '../adapters/storage';
import { readJson, sendError, sendJson } from '../http';
import { isJobId, parseApplication, parseJobInput, parseJobUpdate, parseOpenJobPoint, parseOpenJobsQuery } from './job.input';
import type { JobMutation } from './job.repository';
import type { JobService } from './job.service';

export interface JobDeps {
  accounts: AccountService;
  jobs: JobService;
  storage?: StorageAdapter;
  /** Clock in ms, so tests can pin today. */
  now?: () => number;
}

type Result = JobMutation | Awaited<ReturnType<JobService['apply']>> | 'unknown_category';

const conflictMessages = {
  job_not_open: 'This job can no longer be changed.',
  applications_closed: 'Applications for this job are closed.',
  already_applied: 'You already applied for this job.',
  offering_missing: 'Add this job type to your profile first.',
};
type Work = { run: () => Promise<Result> } | { field: string };

const denied = (response: ServerResponse, permission: string, levelRequired: number) =>
  sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
    permission,
    level_required: levelRequired,
  });

const missing = (response: ServerResponse) =>
  sendError(response, 404, 'not_found', 'Job not found.');

const invalid = (response: ServerResponse, field: string) =>
  sendError(response, 422, 'validation_failed', 'Check the details and try again.', { field });

export function createJobRoutes({ accounts, jobs, storage, now = Date.now }: JobDeps) {
  // In-flight and successful mutations share the same per-user replay store.
  // ponytail: in-memory, per process, like the account replays. Move to a table before a second API instance.
  const replays = new Map<string, { fingerprint: string; pending: Promise<Result> }>();

  async function user(request: IncomingMessage, response: ServerResponse) {
    const found = await signedIn(request, response, { service: accounts });
    if (found && !jobs.available) return void sendError(response, 503, 'jobs_unavailable', 'Jobs are unavailable.');
    return found || undefined;
  }

  async function categories(request: IncomingMessage, response: ServerResponse) {
    const me = await user(request, response);
    if (!me) return;
    if (!can(me, 'account.manage', { ownerId: me.id }, 'read')) return denied(response, 'account.manage', 1);
    sendJson(response, 200, { categories: await jobs.categories(me.id) });
  }

  async function list(request: IncomingMessage, response: ServerResponse) {
    const me = await user(request, response);
    if (!me) return;
    if (!can(me, 'jobs.post', { ownerId: me.id }, 'read')) return denied(response, 'jobs.post', 2);
    sendJson(response, 200, { jobs: await jobs.list(me.id) });
  }

  async function browse(request: IncomingMessage, response: ServerResponse, id?: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'jobs.browse')) return denied(response, 'jobs.browse', 1);
    if (!jobs.available) return sendError(response, 503, 'jobs_unavailable', 'Jobs are unavailable.');
    const params = new URL(request.url ?? '', 'http://localhost').searchParams;
    response.setHeader('Cache-Control', 'no-store');
    if (id !== undefined) {
      if (!isJobId(id)) return missing(response);
      const point = parseOpenJobPoint(params, now());
      if ('field' in point) return invalid(response, point.field);
      const job = await jobs.openDetail(me.id, id.toLowerCase(), point.input);
      return job ? sendJson(response, 200, { job }) : missing(response);
    }
    const query = parseOpenJobsQuery(params, now());
    if ('field' in query) return invalid(response, query.field);
    sendJson(response, 200, await jobs.browse(me.id, query.input));
  }

  async function mutate(
    request: IncomingMessage, response: ServerResponse, userId: string,
    operation: string, successStatus: number, prepare: (body: unknown) => Work,
    parsedBody?: { body: unknown },
  ) {
    const body = parsedBody ? parsedBody.body : await readJson(request);
    const key = request.headers['idempotency-key'];
    const replayId = typeof key === 'string' && key ? `${userId}:${key}` : null;
    const fingerprint = createHash('sha256').update(JSON.stringify([operation, body ?? null])).digest('hex');
    const earlier = replayId ? replays.get(replayId) : undefined;
    if (earlier && earlier.fingerprint !== fingerprint) {
      return sendError(response, 409, 'idempotency_conflict', 'This key was already used with a different request.');
    }

    let pending = earlier?.pending;
    if (!pending) {
      const work = prepare(body);
      if ('field' in work) return invalid(response, work.field);
      pending = work.run();
      if (replayId) replays.set(replayId, { fingerprint, pending });
    }

    // Several callers may be awaiting the same promise. Only evict that promise.
    const forget = () => {
      if (replayId && replays.get(replayId)?.pending === pending) replays.delete(replayId);
    };
    let result: Result;
    try {
      result = await pending;
    } catch (error) {
      forget();
      throw error;
    }
    if (typeof result === 'string') {
      forget();
      if (result === 'unknown_category') return invalid(response, 'category_id');
      if (result === 'not_found') return missing(response);
      return sendError(response, 409, result, conflictMessages[result]);
    }
    if (earlier) response.setHeader('Idempotency-Replayed', 'true');
    sendJson(response, successStatus, result);
  }

  async function post(request: IncomingMessage, response: ServerResponse) {
    const me = await user(request, response);
    if (!me) return;
    if (!can(me, 'jobs.post', { ownerId: me.id })) return denied(response, 'jobs.post', 2);
    await mutate(request, response, me.id, 'post', 201, (body) => {
      const parsed = parseJobInput(body, now());
      return 'field' in parsed ? parsed : { run: () => jobs.post(me.id, parsed.input) };
    });
  }

  async function byId(request: IncomingMessage, response: ServerResponse, rawId: string, cancel: boolean) {
    if (!isJobId(rawId)) return missing(response);
    const id = rawId.toLowerCase();
    const me = await user(request, response);
    if (!me) return;
    const read = request.method === 'GET';
    // The repository only ever returns the caller's own jobs, so the caller is the owner or the job is
    // "not found". Checked before any lookup, so an account that may not post learns nothing about ids.
    if (!can(me, 'jobs.post', { ownerId: me.id }, read ? 'read' : 'write')) {
      return denied(response, 'jobs.post', 2);
    }
    const job = await jobs.findOwn(me.id, id);
    if (!job || job.client_id !== me.id) return missing(response);
    if (read) {
      const detail = await jobs.detail(me.id, id);
      return detail ? sendJson(response, 200, detail) : missing(response);
    }
    await mutate(request, response, me.id, `${id}:${cancel ? 'cancel' : 'update'}`, 200, (body) => {
      if (cancel) return { run: () => jobs.cancel(me.id, id) };
      const parsed = parseJobUpdate(body, now());
      return 'field' in parsed ? parsed : { run: () => jobs.update(me.id, id, parsed.input) };
    });
  }

  async function applicants(request: IncomingMessage, response: ServerResponse, rawId: string) {
    if (!isJobId(rawId)) return missing(response);
    const id = rawId.toLowerCase();
    const me = await user(request, response);
    if (!me) return;
    if (!can(me, 'applicants.review', { ownerId: me.id }, 'read')) {
      return denied(response, 'applicants.review', 2);
    }
    const job = await jobs.findOwn(me.id, id);
    if (!job || job.client_id !== me.id) return missing(response);
    response.setHeader('Cache-Control', 'no-store');
    const rows = await jobs.applicants(me.id, id);
    const cards = await Promise.all(rows.map(async ({ worker: { photo_path, ...worker }, ...row }): Promise<JobApplicant> => {
      let photoUrl: string | null = null;
      if (photo_path && storage) {
        try {
          photoUrl = await storage.signedReadUrl(photo_path, PROFILE_PHOTO_READ_TTL_SECONDS);
        } catch {
          // The rest of the card remains available when its photo cannot be signed.
        }
      }
      return { ...row, worker: { ...worker, photo_url: photoUrl } };
    }));
    sendJson(response, 200, { applicants: cards });
  }

  async function apply(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'applications.create')) return denied(response, 'applications.create', 2);
    if (!isJobId(rawId)) return missing(response);
    if (!jobs.available) return sendError(response, 503, 'jobs_unavailable', 'Jobs are unavailable.');
    const id = rawId.toLowerCase();
    const body = await readJson(request);
    const parsed = parseApplication(body);
    if ('field' in parsed) return invalid(response, parsed.field);
    await mutate(request, response, me.id, `${id}:apply`, 201,
      () => ({ run: () => jobs.apply(me.id, id, parsed.note) }), { body });
  }

  return { categories, list, browse, post, byId, apply, applicants };
}
