import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  ADMIN_LEVELS,
  AUDIT_LOG_PAGE_SIZE,
  can,
  type AdminLevelRequest,
  type AdminLevelResponse,
  type StaffResponse,
} from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendError, sendJson } from '../http';
import { createMutationReplay, invalid } from '../mutate';
import {
  decodeCursor,
  type AdminAuditRepository,
  type AdminLevelOutcome,
} from './audit.repository';

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function parseLevel(body: unknown): AdminLevelRequest | string {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'body';
  const { level, ...extra } = body as Record<string, unknown>;
  const unexpected = Object.keys(extra)[0];
  if (unexpected !== undefined) return unexpected;
  if (level === null) return { level };
  return ADMIN_LEVELS.find((candidate) => candidate === level)
    ? { level: level as AdminLevelRequest['level'] }
    : 'level';
}

/** A-09: the audit log (admin.audit.view) and admin levels (admin.levels.assign). Super admin only. */
export function createAdminAuditRoute(accounts: AccountService, audit?: AdminAuditRepository) {
  const replay = createMutationReplay<{
    outcome: AdminLevelOutcome;
    level: AdminLevelRequest['level'];
  }>(({ outcome }) => outcome === 'ok');

  return async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const match = path.match(/^\/v1\/admin\/(?:(audit-log)|(staff)|users\/([^/]+)\/admin-level)$/);
    if (!match) return sendError(response, 404, 'not_found', 'Not found.');
    const [, log, staff, target] = match;
    const permission = log ? 'admin.audit.view' : 'admin.levels.assign';
    if (!can(me, permission, {}))
      return sendError(response, 403, 'forbidden', 'Your staff account may not do this.');
    const expected = target ? 'PUT' : 'GET';
    if (request.method !== expected) {
      response.setHeader('Allow', expected);
      return sendError(response, 405, 'method_not_allowed', `Use ${expected} for this endpoint.`);
    }
    if (!audit)
      return sendError(response, 503, 'audit_unavailable', 'The audit log is unavailable.');

    if (log) {
      const params = new URL(request.url ?? '/', 'http://localhost').searchParams;
      const rawCursor = params.get('cursor');
      const cursor = rawCursor === null ? undefined : decodeCursor(rawCursor);
      if (cursor === null) return invalid(response, 'cursor');
      const targetType = params.get('targetType') ?? undefined;
      if (targetType !== undefined && !/^[a-z_]{1,40}$/.test(targetType))
        return invalid(response, 'targetType');
      return sendJson(
        response,
        200,
        await audit.listLog(me.id, { cursor, targetType, limit: AUDIT_LOG_PAGE_SIZE }),
      );
    }
    if (staff) {
      const body: StaffResponse = { staff: await audit.listStaff(me.id) };
      return sendJson(response, 200, body);
    }

    const missing = () => sendError(response, 404, 'not_found', 'User not found.');
    if (!target || !uuid.test(target)) return missing();
    return replay(
      request,
      response,
      me.id,
      `admin.level:${target}`,
      (body) => {
        const input = parseLevel(body);
        if (typeof input === 'string') return { field: input };
        return {
          run: async () => ({
            outcome: await audit.setLevel(me.id, target, input.level),
            level: input.level,
          }),
        };
      },
      ({ outcome: result, level }) => {
        if (result === 'not_found') return missing();
        if (result === 'not_staff_account') {
          return sendError(
            response,
            409,
            result,
            'Clients and workers cannot have an admin level.',
          );
        }
        if (result !== 'ok') {
          return sendError(
            response,
            403,
            'forbidden',
            result === 'own_row'
              ? 'You cannot change your own admin level.'
              : 'Your staff account may not do this.',
          );
        }
        const body: AdminLevelResponse = { user: { id: target, level } };
        return sendJson(response, 200, body);
      },
      { requireKey: true },
    );
  };
}
