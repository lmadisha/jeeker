import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, PROFILE_PHOTO_MAX_BYTES, PROFILE_PHOTO_READ_TTL_SECONDS, type ProfilePhotoResponse } from '@jeeker/shared';

import { sendError, sendJson } from '../http';
import { signedIn, type MeDeps } from './routes';

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function imageFormat(bytes: Buffer) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  if (bytes.subarray(0, pngSignature.length).equals(pngSignature)) return { type: 'image/png', ext: 'png' };
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'
    && ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('latin1', 12, 16))) {
    return { type: 'image/webp', ext: 'webp' };
  }
}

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
    const key = request.headers['idempotency-key'];
    if (typeof key !== 'string' || !key.trim() || key.length > 255) {
      return sendError(response, 422, 'validation_failed', 'Send an Idempotency-Key.', { field: 'idempotency_key' });
    }
    if (!storage) return sendError(response, 503, 'storage_unavailable', 'Photo storage is unavailable.');

    const tooLarge = () => {
      response.setHeader('Connection', 'close');
      return sendError(response, 413, 'payload_too_large', 'The profile photo exceeds the size limit.');
    };
    const chunks: Buffer[] = [];
    let size = 0;
    // Preserve the socket long enough to send 413 even when the request is chunked.
    for await (const chunk of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > PROFILE_PHOTO_MAX_BYTES) return tooLarge();
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks, size);
    const format = imageFormat(bytes);
    const contentType = request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
    if (!format || contentType !== format.type) {
      return sendError(response, 415, 'unsupported_media_type', 'Send a JPEG, PNG or WebP matching the Content-Type.');
    }

    const replayId = JSON.stringify([user.id, key]);
    const fingerprint = createHash('sha256').update(bytes).digest('hex');
    const earlier = replays.get(replayId);
    if (earlier && earlier.fingerprint !== fingerprint) {
      return sendError(response, 409, 'idempotency_conflict', 'This key was already used with a different request.');
    }

    const pending = earlier?.pending ?? (async () => {
      const path = `profile-photos/${user.id}/${randomUUID()}.${format.ext}`;
      await storage.put(path, bytes, format.type);
      return (await service.updatePhotoPath(user.id, path)) ? path : null;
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
