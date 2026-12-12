import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  can, PUSH_TEST_COOLDOWN_SECONDS, PUSH_TOKEN_MAX_LENGTH, type DeviceRegistration,
} from '@jeeker/shared';

import messages from '../../../../packages/i18n/src/en.json';
import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import type { PushAdapter } from '../adapters/push';
import { sendError, sendJson } from '../http';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import type { DeviceRepository } from './device.repository';
import { createNotifyUser } from './notify';

function validToken(token: unknown): token is string {
  return typeof token === 'string' && token.length <= PUSH_TOKEN_MAX_LENGTH
    && /^(?:ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(token);
}

function decodeToken(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

type Result = { status: 204 } | { status: 200; sent: number } | { status: 429; seconds: number };

export function createDeviceRoutes(
  service: AccountService,
  devices: DeviceRepository | undefined,
  push: PushAdapter,
  now = Date.now,
) {
  const notifyUser = devices && createNotifyUser(devices, push);
  const mutate = createMutationReplay<Result>((result) => result.status !== 429);
  // ponytail: the cooldown is per API instance. Multiple instances allow one send per user per instance per minute.
  const nextTestAt = new Map<string, number>();
  const cooldownMs = PUSH_TEST_COOLDOWN_SECONDS * 1000;

  return async function deviceRoute(
    request: IncomingMessage, response: ServerResponse, segment: string | undefined,
  ) {
    const isTest = segment === 'test';
    const method = isTest ? 'POST' : segment === undefined ? 'PUT' : 'DELETE';
    // Signing out must still remove this phone's push token after a suspension.
    const user = await signedIn(request, response, { service }, method === 'DELETE');
    if (!user) return;
    if (!can(user, 'account.manage', { ownerId: user.id }, method === 'DELETE' ? 'remove_device' : 'write')) {
      return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission: 'account.manage',
      });
    }
    if (request.method !== method) {
      response.setHeader('Allow', method);
      return sendError(response, 405, 'method_not_allowed', `Use ${method} for this endpoint.`);
    }
    if (!devices || !notifyUser) {
      return sendError(response, 503, 'devices_unavailable', 'Push devices are unavailable.');
    }
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');

    const tokenToRemove = segment && !isTest ? decodeToken(segment) : undefined;
    if (method === 'DELETE' && !validToken(tokenToRemove)) return invalid(response, 'token');

    return mutate(request, response, user.id, method, (body) => {
      if (method === 'PUT') {
        const input = body as Partial<DeviceRegistration> | null;
        const token = input?.token;
        const platform = input?.platform;
        if (!validToken(token)) return { field: 'token' };
        if (platform !== 'ios' && platform !== 'android') return { field: 'platform' };
        return { run: async () => {
          await devices.register(user.id, { token, platform });
          return { status: 204 };
        } };
      }
      if (method === 'DELETE' && tokenToRemove) {
        return { run: async () => {
          await devices.remove(user.id, tokenToRemove);
          return { status: 204 };
        } };
      }
      return { run: async () => {
        const time = now();
        const remaining = (nextTestAt.get(user.id) ?? time) - time;
        if (remaining > 0) return { status: 429, seconds: Math.ceil(remaining / 1000) };
        const until = time + cooldownMs;
        nextTestAt.set(user.id, until);
        setTimeout(() => {
          if (nextTestAt.get(user.id) === until) nextTestAt.delete(user.id);
        }, cooldownMs).unref();
        const sent = await notifyUser(user.id, { title: messages.push.testTitle });
        return { status: 200, sent };
      } };
    }, (result) => {
      if (result.status === 204) response.writeHead(204).end();
      else if (result.status === 200) sendJson(response, 200, { sent: result.sent });
      else {
        response.setHeader('Retry-After', String(result.seconds));
        sendError(response, 429, 'too_many_requests', 'Wait before sending another test push.', {
          retry_after_seconds: result.seconds,
        });
      }
    }, method === 'PUT' ? { requireKey: true } : { requireKey: true, body: tokenToRemove });
  };
}
