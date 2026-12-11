import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, NOTIFICATIONS_MARK_MAX_IDS } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendError, sendJson } from '../http';
import { isJobId } from '../jobs/job.input';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import { parseNoticeCursor, type NotificationRepository } from './notification.repository';

/** GET /v1/notifications and POST /v1/notifications/read. A user sees and marks only their own. */
export function createNotificationRoutes(accounts: AccountService, notifications?: NotificationRepository) {
  const mutate = createMutationReplay<204>(() => false);

  return async function notificationRoute(request: IncomingMessage, response: ServerResponse, action?: 'read') {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const write = action === 'read';
    if (!can(me, 'account.manage', { ownerId: me.id }, write ? 'write' : 'read')) {
      return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission: 'account.manage',
      });
    }
    if (request.method !== (write ? 'POST' : 'GET')) {
      response.setHeader('Allow', write ? 'POST' : 'GET');
      return sendError(response, 405, 'method_not_allowed', `Use ${write ? 'POST' : 'GET'} for this endpoint.`);
    }
    if (!notifications) return sendError(response, 503, 'notifications_unavailable', 'Notifications are unavailable.');

    if (!write) {
      const before = new URL(request.url ?? '', 'http://localhost').searchParams.get('before');
      const cursor = before === null ? null : parseNoticeCursor(before);
      if (before !== null && !cursor) return invalid(response, 'before');
      return sendJson(response, 200, await notifications.list(me.id, cursor));
    }

    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    return mutate(request, response, me.id, 'notifications.read', (body) => {
      const input = body && typeof body === 'object' ? body as { ids?: unknown; all?: unknown } : {};
      if (input.all === true && input.ids === undefined) return { run: async () => {
        await notifications.markRead(me.id, { all: true });
        return 204 as const;
      } };
      const { ids } = input;
      if (input.all !== undefined || !Array.isArray(ids) || ids.length === 0 || ids.length > NOTIFICATIONS_MARK_MAX_IDS
        || !ids.every((id) => typeof id === 'string' && isJobId(id))) return { field: 'ids' };
      return { run: async () => {
        await notifications.markRead(me.id, { ids: ids.map((id: string) => id.toLowerCase()) });
        return 204 as const;
      } };
    }, () => { response.writeHead(204).end(); }, { requireKey: true });
  };
}
