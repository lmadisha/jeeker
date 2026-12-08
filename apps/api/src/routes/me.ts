import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, getLevel, permissionsFor, type MeResponse } from '@jeeker/shared';

import { bearerToken, type AuthAdapter } from '../adapters/auth';
import { sendError, sendJson } from '../http';
import type { UserRepository } from '../repositories/users';

export interface MeDeps {
  auth?: AuthAdapter;
  users?: UserRepository;
}

export async function handleGetMe(request: IncomingMessage, response: ServerResponse, { auth, users }: MeDeps) {
  const unauthenticated = () => sendError(response, 401, 'unauthenticated', 'Sign in to continue.');

  // No adapter configured (production before #61): every authenticated route is a 401.
  const token = bearerToken(request.headers.authorization);
  const userId = auth && token ? await auth.authenticate(token) : null;
  if (!userId) return unauthenticated();

  if (!users) return sendError(response, 503, 'users_unavailable', 'Accounts are unavailable.');
  const user = await users.findById(userId);
  if (!user) return unauthenticated();

  // docs/api.md: any signed-in user. account.manage (read) covers app users; an admin level covers admin-only accounts.
  if (!user.adminLevel && !can(user, 'account.manage', { ownerId: user.id }, 'read')) {
    return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
      permission: 'account.manage',
      level_required: 1,
    });
  }

  const permissions = permissionsFor(user);
  const body: MeResponse = {
    id: user.id,
    types: user.types,
    level: getLevel(user),
    admin_level: user.adminLevel,
    suspended: user.suspended,
    permissions,
  };
  sendJson(response, 200, body);
}
