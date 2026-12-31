import { sendPhoneRefusal } from '../accounts/phone-gate';
import { sendEmailRefusal } from '../accounts/email-gate';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, PROFILE_PHOTO_READ_TTL_SECONDS, type JobApplicant, type OpenJob, type OpenJobCard, type Permission, type PermissionUser } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import type { StorageAdapter } from '../adapters/storage';
import { readJson, sendDenied, sendError, sendJson, sendRateLimited } from '../http';
import { rankApplicants } from '../matching/score';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import {
  isJobId,
  parseApplication,
  parseJobInput,
  parseJobUpdate,
  parseOpenJobPoint,
  parseOpenJobsQuery,
} from './job.input';
import type { ApplicationReviewResult, JobMutation, WithdrawResult } from './job.repository';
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
  blocked: 'A block prevents this interaction.',
  offering_missing: 'Add this job type to your profile first.',
  requirement_missing: 'Add the certificates this job needs first.',
};
type Work = { run: () => Promise<Result> } | { field: string };

const denied = (response: ServerResponse, me: PermissionUser, permission: Permission, levelRequired: number) =>
  sendDenied(response, me, 'Your account may not do this.', {
    permission,
    level_required: levelRequired,
  });

const missing = (response: ServerResponse) =>
  sendError(response, 404, 'not_found', 'Job not found.');

function jobCard({ id, title, category_name, starts_at, price_cents, currency, distance_m, urgent, area }: OpenJob): OpenJobCard {
  return { id, title, category_name, starts_at, price_cents, currency, distance_m, urgent, area };
}

export function createJobRoutes({ accounts, jobs, storage, now = Date.now }: JobDeps) {
  const replay = createMutationReplay<Result>((result) => typeof result !== 'string' && !('kind' in result));

  const reviewReplay = createMutationReplay<ApplicationReviewResult>((result) => typeof result !== 'string');

  const withdrawReplay = createMutationReplay<WithdrawResult>((result) => typeof result !== 'string');

  async function user(request: IncomingMessage, response: ServerResponse) {
    const found = await signedIn(request, response, { service: accounts });
    if (found && !jobs.available)
      return void sendError(response, 503, 'jobs_unavailable', 'Jobs are unavailable.');
    return found || undefined;
  }

  async function categories(request: IncomingMessage, response: ServerResponse) {
    const me = await user(request, response);
    if (!me) return;
    if (!can(me, 'account.manage', { ownerId: me.id }, 'read'))
      return denied(response, me, 'account.manage', 1);
    // A category staff just added or deactivated must show at once, so no cache keeps the old list.
    response.setHeader('Cache-Control', 'no-store');
    sendJson(response, 200, { categories: await jobs.categories(me.id) });
  }

  async function list(request: IncomingMessage, response: ServerResponse) {
    const me = await user(request, response);
    if (!me) return;
    if (!can(me, 'jobs.post', { ownerId: me.id }, 'read')) return denied(response, me, 'jobs.post', 2);
    sendJson(response, 200, { jobs: await jobs.list(me.id) });
  }

  async function browse(request: IncomingMessage, response: ServerResponse, id?: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'jobs.browse')) return denied(response, me, 'jobs.browse', 1);
    if (!jobs.available)
      return sendError(response, 503, 'jobs_unavailable', 'Jobs are unavailable.');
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
    const page = await jobs.browse(me.id, query.input);
    sendJson(response, 200, params.get('view') === 'card'
      ? { ...page, jobs: page.jobs.map(jobCard) }
      : page);
  }

  async function recommend(request: IncomingMessage, response: ServerResponse) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'recommendations.view')) return denied(response, me, 'recommendations.view', 1);
    if (!jobs.available)
      return sendError(response, 503, 'jobs_unavailable', 'Jobs are unavailable.');
    response.setHeader('Cache-Control', 'no-store');
    try {
      const result = await jobs.recommend(me.id, now());
      const params = new URL(request.url ?? '', 'http://localhost').searchParams;
      sendJson(response, 200, params.get('view') === 'card'
        ? { jobs: result.jobs.map((job) => ({ ...jobCard(job), reason: job.reason, requirements: job.requirements })) }
        : result);
    } catch {
      if (!response.destroyed) sendError(response, 503, 'jobs_unavailable', 'Jobs are unavailable.');
    }
  }

  async function mutate(
    request: IncomingMessage,
    response: ServerResponse,
    userId: string,
    operation: string,
    successStatus: number,
    prepare: (body: unknown) => Work,
    options?: { body: unknown; requireKey?: boolean },
  ) {
    await replay(
      request,
      response,
      userId,
      operation,
      prepare,
      (result) => {
        if (typeof result === 'object' && 'kind' in result) {
          if (result.kind === 'limit_too_low') return invalid(response, 'applicant_cap');
          if (result.kind === 'address_in_text') {
            return sendError(response, 422, 'validation_failed', 'Check the details and try again.', { field: result.field, reason: result.kind });
          }
          return sendError(response, 409, 'requirement_missing', conflictMessages.requirement_missing, {
            requirements: result.names,
          });
        }
        if (typeof result === 'string') {
          if (result === 'unknown_category') return invalid(response, 'category_id');
          if (result === 'not_found') return missing(response);
          if (result === 'email_unverified') return sendEmailRefusal(response, result);
          if (result === 'phone_required') return sendPhoneRefusal(response, result);
          return sendError(response, 409, result, conflictMessages[result]);
        }
        sendJson(response, successStatus, result);
      },
      options,
    );
  }

  async function post(request: IncomingMessage, response: ServerResponse) {
    const me = await user(request, response);
    if (!me) return;
    if (!can(me, 'jobs.post', { ownerId: me.id })) return denied(response, me, 'jobs.post', 2);
    await mutate(request, response, me.id, 'post', 201, (body) => {
      const parsed = parseJobInput(body, now());
      return 'field' in parsed ? parsed : { run: () => jobs.post(me.id, parsed.input) };
    });
  }

  async function byId(
    request: IncomingMessage,
    response: ServerResponse,
    rawId: string,
    cancel: boolean,
  ) {
    if (!isJobId(rawId)) return missing(response);
    const id = rawId.toLowerCase();
    const me = await user(request, response);
    if (!me) return;
    const read = request.method === 'GET';
    // The repository only ever returns the caller's own jobs, so the caller is the owner or the job is
    // "not found". Checked before any lookup, so an account that may not post learns nothing about ids.
    if (!can(me, 'jobs.post', { ownerId: me.id }, read ? 'read' : 'write')) {
      return denied(response, me, 'jobs.post', 2);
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
      return denied(response, me, 'applicants.review', 2);
    }
    const job = await jobs.findOwn(me.id, id);
    if (!job || job.client_id !== me.id) return missing(response);
    response.setHeader('Cache-Control', 'no-store');
    const rows = rankApplicants(await jobs.applicants(me.id, id));
    const reasons = await jobs.applicantReasons(me.id, rows);
    const cards = await Promise.all(
      rows.map(async (row, index): Promise<JobApplicant> => {
        const { photo_path, ...worker } = row.worker;
        const { application_id, status, shortlisted, note, applied_at, offering } = row;
        let photoUrl: string | null = null;
        if (photo_path && storage) {
          try {
            photoUrl = await storage.signedReadUrl(photo_path, PROFILE_PHOTO_READ_TTL_SECONDS);
          } catch {
            // The rest of the card remains available when its photo cannot be signed.
          }
        }
        const card = { ...worker, photo_url: photoUrl };
        return { application_id, status, shortlisted, note, applied_at, worker: card, offering, reason: reasons[index]! };
      }),
    );
    sendJson(response, 200, { applicants: cards });
  }

  async function apply(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'applications.create')) return denied(response, me, 'applications.create', 2);
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    if (!isJobId(rawId)) return missing(response);
    if (!jobs.available)
      return sendError(response, 503, 'jobs_unavailable', 'Jobs are unavailable.');
    const id = rawId.toLowerCase();
    const body = await readJson(request);
    const parsed = parseApplication(body);
    if ('field' in parsed) return invalid(response, parsed.field);
    await mutate(
      request,
      response,
      me.id,
      `${id}:apply`,
      201,
      () => ({ run: () => jobs.apply(me.id, id, parsed.note) }),
      { body, requireKey: true },
    );
  }

  /** Reads only: nothing is saved or sent, so no Idempotency-Key. The worker applies as before. */
  async function draftNote(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'applications.create')) return denied(response, me, 'applications.create', 2);
    if (!isJobId(rawId)) return missing(response);
    if (!jobs.available)
      return sendError(response, 503, 'jobs_unavailable', 'Jobs are unavailable.');
    const result = await jobs.draftNote(me.id, rawId.toLowerCase());
    response.setHeader('Cache-Control', 'no-store');
    if (typeof result === 'object' && 'kind' in result) {
      if (result.kind === 'rate_limited') {
        return sendRateLimited(response, result.retryAfterSeconds, 'Too many draft requests.');
      }
      return sendError(response, 409, 'requirement_missing', conflictMessages.requirement_missing, { requirements: result.names });
    }
    if (typeof result !== 'string') return sendJson(response, 200, result);
    if (result === 'not_found') return missing(response);
    sendError(response, 409, result, conflictMessages[result]);
  }

  async function reviewApplication(request: IncomingMessage, response: ServerResponse, rawId: string, reject: boolean) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'applicants.review', { ownerId: me.id })) {
      return denied(response, me, 'applicants.review', 2);
    }
    const notFound = () => sendError(response, 404, 'not_found', 'Application not found.');
    if (!isJobId(rawId)) return notFound();
    if (!jobs.available)
      return sendError(response, 503, 'jobs_unavailable', 'Jobs are unavailable.');

    const id = rawId.toLowerCase();
    const job = await jobs.findApplicationOwner(me.id, id);
    if (!job || !can(me, 'applicants.review', { ownerId: job.client_id })) return notFound();
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');

    const operation = reject ? 'reject' : 'shortlist';
    const body = reject ? { body: await readJson(request, undefined, {}) } : {};
    await reviewReplay(
      request,
      response,
      me.id,
      `${id}:${operation}`,
      (body) => {
        if (reject) {
          if (typeof body !== 'object' || body === null || Array.isArray(body) || Object.keys(body).length) {
            return { field: 'body' };
          }
          return { run: () => jobs.rejectApplication(me.id, id) };
        }
        if (typeof body !== 'object' || body === null || Array.isArray(body)) return { field: 'shortlisted' };
        const { shortlisted } = body as Record<string, unknown>;
        if (Object.keys(body).length !== 1 || typeof shortlisted !== 'boolean') return { field: 'shortlisted' };
        return { run: () => jobs.setShortlisted(me.id, id, shortlisted) };
      },
      (result) => {
        if (result === 'not_found') return notFound();
        if (result === 'blocked') return sendError(response, 409, result, conflictMessages.blocked);
        if (result === 'application_not_pending') {
          return sendError(response, 409, result, 'This application is no longer pending.');
        }
        sendJson(response, 200, { application: result });
      },
      { requireKey: true, ...body },
    );
  }

  async function myApplications(request: IncomingMessage, response: ServerResponse) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'applications.view', { ownerId: me.id }, 'read')) return denied(response, me, 'applications.view', 1);
    if (!jobs.available) return sendError(response, 503, 'jobs_unavailable', 'Jobs are unavailable.');
    sendJson(response, 200, { applications: await jobs.listApplications(me.id) });
  }

  async function withdraw(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'applications.withdraw', { ownerId: me.id })) return denied(response, me, 'applications.withdraw', 2);
    const notFound = () => sendError(response, 404, 'not_found', 'Application not found.');
    if (!isJobId(rawId)) return notFound();
    if (!jobs.available) return sendError(response, 503, 'jobs_unavailable', 'Jobs are unavailable.');

    const id = rawId.toLowerCase();
    const application = await jobs.findWorkerApplicationOwner(me.id, id);
    if (!application || !can(me, 'applications.withdraw', { ownerId: application.worker_id })) return notFound();
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');

    await withdrawReplay(
      request,
      response,
      me.id,
      `${id}:withdraw`,
      (body) => {
        if (typeof body !== 'object' || body === null || Array.isArray(body) || Object.keys(body).length) {
          return { field: 'body' };
        }
        return { run: () => jobs.withdrawApplication(me.id, id) };
      },
      (result) => {
        if (result === 'not_found') return notFound();
        if (result === 'already_hired') return sendError(response, 409, result, 'This application has already been hired.');
        if (result === 'not_pending') return sendError(response, 409, result, 'This application is no longer pending.');
        if (result === 'booking_pending') return sendError(response, 409, result, 'The client is paying for this booking.');
        sendJson(response, 200, { application: result });
      },
      { body: await readJson(request, undefined, {}), requireKey: true },
    );
  }

  return { categories, list, browse, recommend, post, byId, apply, draftNote, applicants, reviewApplication, myApplications, withdraw };
}
