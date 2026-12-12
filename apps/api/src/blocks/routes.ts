import type { IncomingMessage, ServerResponse } from 'node:http';

import { can } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { readJson, sendError, sendJson } from '../http';
import { isJobId } from '../jobs/job.input';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import type { BlockRepository, BlockResult } from './block.repository';

const permission = 'users.block';

export function createBlockRoutes(accounts: AccountService, blocks?: BlockRepository) {
  const replay = createMutationReplay<BlockResult>((result) => typeof result === 'boolean');

  return async (request: IncomingMessage, response: ServerResponse, rawId: string) => {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, permission, { ownerId: me.id })) {
      return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission, level_required: 1,
      });
    }
    const read = request.method === 'GET';
    if (!read && !mutationKey(request)) return invalid(response, 'idempotency_key');

    response.setHeader('Cache-Control', 'no-store');
    const missing = () => sendError(response, 404, 'not_found', 'User not found.');
    if (!isJobId(rawId)) return missing();
    if (!blocks) return sendError(response, 503, 'blocks_unavailable', 'Blocking is unavailable.');
    const id = rawId.toLowerCase();
    const send = (result: BlockResult) => {
      if (result === 'not_found') return missing();
      if (result === 'cannot_block_self') return sendError(response, 422, result, 'You cannot block yourself.');
      sendJson(response, 200, { blocked: result });
    };
    if (read) return send(await blocks.get(me.id, id));

    const blocked = request.method === 'PUT';
    return replay(request, response, me.id, `blocks:${id}:${request.method}`, (body) => {
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length)
        return { field: 'body' };
      return { run: () => blocks.set(me.id, id, blocked) };
    }, send, { body: await readJson(request, undefined, {}), requireKey: true });
  };
}
