import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, PROFILE_PHOTO_MAX_BYTES, PROFILE_PHOTO_READ_TTL_SECONDS, type ProfilePhotoResponse } from '@jeeker/shared';

import { sendError, sendJson } from '../http';
import { readImage } from '../image-upload';
import { mutationKey } from '../mutate';
import { signedIn, type MeDeps } from './routes';

export function createPhotoRoute(deps: MeDeps) {
  // Like job writes, share in-flight work and replays within this API process.
  // Keep just the fingerprint and object path once done, so replays can sign a fresh URL.
  const replays = new Map<string, { fingerprint: string; pending: Promise<string | null> }>();
  const { storage, service } = deps;

  return async function upload(request: IncomingMessage, response: ServerResponse) {
    const user = await signedIn(request, response, deps);
    if (!user) return;
    if (!can(user, 'account.manage', { ownerId: user.id })) {
      return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission: 'account.manage', level_required: 1,
      });
    }
    const key = mutationKey(request);
    if (!key) {
      return sendError(response, 422, 'validation_failed', 'Send an Idempotency-Key.', { field: 'idempotency_key' });
    }
    if (!storage) return sendError(response, 503, 'storage_unavailable', 'Photo storage is unavailable.');

    const image = await readImage(request, response, PROFILE_PHOTO_MAX_BYTES, 'The profile photo exceeds the size limit.');
    if (!image) return;
    const { bytes, format } = image;

    const replayId = JSON.stringify([user.id, key]);
    const fingerprint = createHash('sha256').update(bytes).digest('hex');
    const earlier = replays.get(replayId);
    if (earlier && earlier.fingerprint !== fingerprint) {
      return sendError(response, 409, 'idempotency_conflict', 'This key was already used with a different request.');
    }

    const pending = earlier?.pending ?? (async () => {
      const path = `profile-photos/${user.id}/${randomUUID()}.${format.ext}`;
      let uploaded = false;
      let saved = false;
      try {
        saved = await service.updatePhotoPath(user.id, path, async () => {
          uploaded = true;
          await storage.put(path, bytes, format.type);
        });
        return saved ? path : null;
      } finally {
        if (uploaded && !saved) await storage.delete(path).catch(() => undefined);
      }
    })();
    if (!earlier) replays.set(replayId, { fingerprint, pending });
    let path: string | null;
    try {
      path = await pending;
    } catch (error) {
      if (replays.get(replayId)?.pending === pending) replays.delete(replayId);
      throw error;
    }
    if (!path) {
      if (replays.get(replayId)?.pending === pending) replays.delete(replayId);
      return sendError(response, 401, 'unauthenticated', 'Sign in to continue.');
    }

    response.setHeader('Cache-Control', 'no-store');
    if (earlier) response.setHeader('Idempotency-Replayed', 'true');
    const body: ProfilePhotoResponse = { photo_url: await storage.signedReadUrl(path, PROFILE_PHOTO_READ_TTL_SECONDS) };
    sendJson(response, 200, body);
  };
}
