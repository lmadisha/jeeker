import type { IncomingMessage, ServerResponse } from 'node:http';

import { can } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendError, sendJson } from '../http';
import { createMutationReplay } from '../mutate';
import { isCategoryId, parseOfferingInput } from './offering.input';
import type { OfferingRepository, OfferingSave } from './offering.repository';

export interface OfferingDeps {
  accounts: AccountService;
  offerings?: OfferingRepository;
}

export function createOfferingRoutes({ accounts, offerings }: OfferingDeps) {
  const replay = createMutationReplay<OfferingSave>((result) => result !== 'not_found');

  async function worker(
    request: IncomingMessage,
    response: ServerResponse,
    access: 'read' | 'write',
  ) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!offerings)
      return void sendError(response, 503, 'offerings_unavailable', 'Offerings are unavailable.');
    if (!can(me, 'offerings.manage', { ownerId: me.id }, access)) {
      return void sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission: 'offerings.manage',
        level_required: 1,
      });
    }
    return me;
  }

  async function list(request: IncomingMessage, response: ServerResponse) {
    const me = await worker(request, response, 'read');
    if (!me) return;
    response.setHeader('Cache-Control', 'no-store');
    sendJson(response, 200, { offerings: await offerings!.list(me.id) });
  }

  async function save(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await worker(request, response, 'write');
    if (!me) return;
    if (!isCategoryId(rawId)) return sendError(response, 404, 'not_found', 'Category not found.');
    const categoryId = rawId.toLowerCase();
    await replay(
      request,
      response,
      me.id,
      `${categoryId}:save`,
      (body) => {
        const parsed = parseOfferingInput(body);
        return 'field' in parsed
          ? parsed
          : { run: () => offerings!.save(me.id, categoryId, parsed.input) };
      },
      (result) =>
        result === 'not_found'
          ? sendError(response, 404, 'not_found', 'Category not found.')
          : sendJson(response, result.created ? 201 : 200, { offering: result.offering }),
      { requireKey: true },
    );
  }

  return { list, save };
}
