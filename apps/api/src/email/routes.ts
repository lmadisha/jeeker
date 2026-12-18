import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { can } from '@jeeker/shared';

import { sendError, sendJson } from '../http';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import type { EmailOutbox } from './outbox';

const digest = (value: string) => createHash('sha256').update(value).digest();

export function createEmailOutboxTask(secret?: string, outbox?: EmailOutbox) {
  const expected = secret ? digest(secret) : undefined;
  const replay = createMutationReplay<Awaited<ReturnType<EmailOutbox['drain']>>>(() => true);
  const permission = 'tasks.email_outbox';
  return async function drainEmailOutbox(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('Cache-Control', 'no-store');
    const token = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? '')?.[1];
    const authenticated = !!expected && !!token && timingSafeEqual(expected, digest(token));
    const allowed = can({ service: 'scheduler', authenticated }, permission, {});
    if (!expected) return sendError(response, 503, 'email_outbox_unavailable', 'Email outbox is unavailable.');
    if (!allowed) return sendError(response, 401, 'unauthenticated', 'Scheduler authentication is required.');
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return sendError(response, 405, 'method_not_allowed', 'Use POST for this endpoint.');
    }
    if (!outbox) return sendError(response, 503, 'email_outbox_unavailable', 'Email outbox is unavailable.');
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');

    await replay(
      request, response, 'scheduler', permission,
      () => ({ run: () => outbox.drain() }),
      (counts) => sendJson(response, 200, counts),
      { requireKey: true, body: null },
    );
  };
}
