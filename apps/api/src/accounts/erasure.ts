import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, type AccountDeletionResponse } from '@jeeker/shared';

import { bearerToken } from '../adapters/auth';
import type { StorageAdapter } from '../adapters/storage';
import { disputePhotoPrefix } from '../bookings/dispute-evidence';
import { readJson, sendError, sendJson } from '../http';
import { mutationKey } from '../mutate';
import type { AccountService } from './account.service';
import { tooManyChanges } from './routes';
import type { ErasureTask, UserRepository } from './user.repository';

export function accountErasure(service: AccountService, users?: UserRepository, storage?: StorageAdapter) {
  const active = new Map<string, Promise<void>>();

  function cleanup(task: ErasureTask) {
    const existing = active.get(task.id);
    if (existing) return existing;
    const work = (async () => {
      if (!storage || !users) throw new Error('Account storage unavailable');
      const prefixes = ['profile-photos', 'id-documents', 'certificates', 'offering-media'].map((kind) => `${kind}/${task.id}/`);
      for (const booking of task.bookings ?? []) {
        prefixes.push(disputePhotoPrefix(task.id, booking.id));
        if (booking.worker) prefixes.push(`bookings/${booking.id}/proof/`);
      }
      const paths = new Set(task.paths);
      for (const prefix of prefixes) {
        for (const path of await storage.list(prefix)) paths.add(path);
      }
      let failed = false;
      for (const path of paths) {
        try {
          await storage.delete(path, true);
        } catch {
          failed = true;
        }
      }
      if (failed) throw new Error('Account storage removal failed');
      for (const path of task.paths) {
        if (!prefixes.some((prefix) => path.startsWith(prefix)) && await storage.exists(path, true)) {
          throw new Error('Account object still exists');
        }
      }
      for (const prefix of prefixes) {
        if ((await storage.list(prefix)).length) throw new Error('Account prefix is not empty');
      }
      await users.finishErasure(task.id);
    })().finally(() => active.delete(task.id));
    active.set(task.id, work);
    return work;
  }

  let sweeping = false;
  async function sweep() {
    if (!users || !storage || sweeping) return;
    sweeping = true;
    try {
      for (const task of await users.listErasures()) await cleanup(task).catch(() => undefined);
    } finally {
      sweeping = false;
    }
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return sendError(response, 405, 'method_not_allowed', 'Use POST to request account deletion.');
    }
    response.setHeader('Cache-Control', 'no-store');
    const token = bearerToken(request.headers.authorization);
    const user = token && await service.authenticate(token);
    if (token === null) return unauthenticated(response);
    if (user === 'unavailable') return unavailable(response);
    if (user && await tooManyChanges(request, response, service, user.id)) return;
    if (user && !can(user, 'account.manage', { ownerId: user.id })) return forbidden(response);
    const key = mutationKey(request);
    if (!key) return sendError(response, 422, 'validation_failed', 'Send an Idempotency-Key.', { field: 'idempotency_key' });
    const body = await readJson(request) as { confirm?: unknown } | null;
    if (body?.confirm !== true) return sendError(response, 422, 'validation_failed', 'Confirm account deletion.', { field: 'confirm' });
    if (!users || !storage) return unavailable(response);
    if (user) {
      try {
        await storage.checkErasureAvailable?.(user.id);
      } catch {
        return unavailable(response);
      }
    }

    const result = await service.beginErasure(token, key, !!user);
    if (!result || result.state === 'signed_out') return unauthenticated(response);
    if (result.state === 'forbidden') return forbidden(response);
    if (result.state === 'blocked') return sendError(response, 409, 'account_deletion_bookings_open', 'Finish open bookings before deleting your account.');
    if (result.state === 'pending') {
      try {
        await cleanup(result.task);
      } catch {
        return sendError(response, 503, 'account_deletion_cleanup_pending', 'Account cleanup is pending. Retry to verify deletion.');
      }
    }
    return sendJson(response, 200, { deleted: true } satisfies AccountDeletionResponse);
  }

  return { handle, sweep };
}

export function startAccountErasure(erasure: { sweep(): Promise<void> }) {
  const sweep = () => void erasure.sweep().catch(() => console.error('Account cleanup sweep failed'));
  const timer = setInterval(sweep, 30_000).unref();
  sweep();
  return () => clearInterval(timer);
}

function unauthenticated(response: ServerResponse) {
  return sendError(response, 401, 'unauthenticated', 'Sign in to continue.');
}

function forbidden(response: ServerResponse) {
  return sendError(response, 403, 'permission_denied', 'You cannot delete this account.', { permission: 'account.manage' });
}

function unavailable(response: ServerResponse) {
  return sendError(response, 503, 'account_deletion_unavailable', 'Account deletion is unavailable. Try again.');
}
