import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, denialReason, CHAT_MESSAGE_MAX_CHARS, PROFILE_PHOTO_READ_TTL_SECONDS } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import type { StorageAdapter } from '../adapters/storage';
import { sendDenied, sendError, sendJson } from '../http';
import { isJobId } from '../jobs/job.input';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import type { ChatRepository, SendResult } from './chat.repository';

const missing = (response: ServerResponse) =>
  sendError(response, 404, 'not_found', 'Conversation not found.');

function validTimestamp(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/.test(value)
    || value.startsWith('0000') || !Number.isFinite(Date.parse(value))) return false;
  const date = value.slice(0, 10);
  return new Date(date).toISOString().startsWith(date);
}

export function createChatRoutes(accounts: AccountService, chats?: ChatRepository, storage?: StorageAdapter) {
  // The repository keeps durable replays. Only coalesce requests that are still in flight here.
  const replay = createMutationReplay<SendResult>(() => false);

  return async function chat(request: IncomingMessage, response: ServerResponse, rawId?: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const id = rawId?.toLowerCase();
    if (id !== undefined && !isJobId(id)) return missing(response);
    if (!can(me, 'chat.use', { ownerId: me.id })) {
      return id === undefined || denialReason(me, 'chat.use', { ownerId: me.id }) === 'id_not_verified'
        ? sendDenied(response, me, 'Your account may not use chat.', {
          permission: 'chat.use', level_required: 2,
        })
        : missing(response);
    }
    if (!chats) return sendError(response, 503, 'chat_unavailable', 'Chat is unavailable.');

    if (id === undefined) {
      const threads = await Promise.all((await chats.listThreads(me.id)).map(async ({ other, ...thread }) => ({
        ...thread,
        other: {
          id: other.id, first_name: other.first_name,
          photo_url: other.photo_path && storage
            ? await storage.signedReadUrl(other.photo_path, PROFILE_PHOTO_READ_TTL_SECONDS).catch(() => null)
            : null,
        },
      })));
      return sendJson(response, 200, { threads });
    }

    const party = await chats.findParty(me.id, id);
    if (!can(me, 'chat.use', { ownerId: party ? me.id : undefined })) return missing(response);

    if (request.method === 'GET') {
      const after = new URL(request.url ?? '', 'http://localhost').searchParams.get('after');
      if (after !== null && !isJobId(after) && !validTimestamp(after)) return invalid(response, 'after');
      const result = await chats.listMessages(me.id, id, after && isJobId(after) ? after.toLowerCase() : after ?? undefined);
      if (result === 'invalid_cursor') return invalid(response, 'after');
      return result ? sendJson(response, 200, result) : missing(response);
    }

    const key = mutationKey(request);
    if (!key) return invalid(response, 'idempotency_key');
    return replay(request, response, me.id, `chat.send:${id}`, (input) => {
      const raw = input && typeof input === 'object' && 'body' in input ? input.body : null;
      const body = typeof raw === 'string' ? raw.trim() : '';
      if (!body || [...body].length > CHAT_MESSAGE_MAX_CHARS || /[\u0000\uD800-\uDFFF]/u.test(body)) return { field: 'body' };
      return { run: () => chats.sendMessage(me.id, id, body, key) };
    }, (result) => {
      switch (result) {
        case 'not_found': return missing(response);
        case 'blocked': return sendError(response, 409, result, 'A block prevents this interaction.');
        case 'thread_closed': return sendError(response, 409, result, 'This conversation is read-only.');
        case 'idempotency_conflict': return sendError(response, 409, result, 'This key was already used with a different request.');
        default: return sendJson(response, 201, { message: result });
      }
    }, { requireKey: true });
  };
}
