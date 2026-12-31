import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, OFFERING_CLIP_MAX_BYTES, OFFERING_CLIP_MAX_SECONDS, OFFERING_PHOTO_MAX_BYTES } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import type { StorageAdapter } from '../adapters/storage';
import { sendError, sendJson } from '../http';
import { clipDurationWithin, readClip, readImage, uploadContentType } from '../image-upload';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import { signMediaByCategory, signOfferingMedia } from './media';
import { isCategoryId, parseOfferingInput } from './offering.input';
import type { OfferingMediaAdd, OfferingRepository, OfferingSave } from './offering.repository';

export interface OfferingDeps {
  accounts: AccountService;
  offerings?: OfferingRepository;
  storage?: StorageAdapter;
}

export function createOfferingRoutes({ accounts, offerings, storage }: OfferingDeps) {
  const replay = createMutationReplay<OfferingSave>((result) => result !== 'not_found');
  const mediaReplay = createMutationReplay<OfferingMediaAdd | boolean>(
    (result) => result === true || typeof result === 'object',
  );

  async function worker(
    request: IncomingMessage,
    response: ServerResponse,
    access: 'read' | 'write',
  ) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'offerings.manage', { ownerId: me.id }, access)) {
      return void sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission: 'offerings.manage',
        level_required: 1,
      });
    }
    if (!offerings)
      return void sendError(response, 503, 'offerings_unavailable', 'Offerings are unavailable.');
    return me;
  }

  async function list(request: IncomingMessage, response: ServerResponse) {
    const me = await worker(request, response, 'read');
    if (!me) return;
    response.setHeader('Cache-Control', 'no-store');
    const rows = await offerings!.list(me.id);
    const media = await signMediaByCategory(storage, rows.length && storage
      ? await offerings!.listMedia(me.id, me.id, false) : []);
    sendJson(response, 200, {
      offerings: rows.map((row) => ({ ...row, media: media.get(row.category_id) ?? [] })),
    });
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

  async function upload(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await worker(request, response, 'write');
    if (!me) return;
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    if (!isCategoryId(rawId)) return sendError(response, 404, 'not_found', 'Offering not found.');
    const categoryId = rawId.toLowerCase();
    const offeringId = await offerings!.findOfferingId(me.id, categoryId);
    if (!offeringId) return sendError(response, 404, 'not_found', 'Offering not found.');
    if (!storage) return sendError(response, 503, 'storage_unavailable', 'Media storage is unavailable.');

    const file = uploadContentType(request)?.startsWith('video/')
      ? await readClip(request, response, OFFERING_CLIP_MAX_BYTES, 'The clip exceeds the size limit.')
      : await readImage(request, response, OFFERING_PHOTO_MAX_BYTES, 'The photo exceeds the size limit.');
    if (!file) return;

    const kind = file.format.type.startsWith('video/') ? 'clip' : 'photo';
    if (kind === 'clip') {
      const fits = clipDurationWithin(file.bytes, OFFERING_CLIP_MAX_SECONDS);
      if (fits === undefined) {
        return sendError(response, 415, 'unsupported_media_type', 'Send a clip with a readable duration.');
      }
      if (!fits) {
        return sendError(response, 422, 'validation_failed', `Clips can be at most ${OFFERING_CLIP_MAX_SECONDS} seconds.`, { field: 'clip_duration' });
      }
    }
    const fingerprint = createHash('sha256').update(file.bytes).digest('hex');
    await mediaReplay(request, response, me.id, `${offeringId}:upload`,
      () => ({ run: () => offerings!.addMedia(me.id, offeringId, kind, async () => {
        const path = `offering-media/${me.id}/${offeringId}/${randomUUID()}.${file.format.ext}`;
        // Chrome on Android downloads video/quicktime and plays the same file as video/mp4.
        await storage.put(path, file.bytes, kind === 'clip' ? 'video/mp4' : file.format.type);
        return path;
      }) }),
      async (result) => {
        if (result === 'media_limit_reached') {
          return sendError(response, 409, result, 'This offering has reached its media limit.');
        }
        if (typeof result !== 'object') return sendError(response, 404, 'not_found', 'Offering not found.');
        response.setHeader('Cache-Control', 'no-store');
        sendJson(response, 201, { media: await signOfferingMedia(storage, result) });
      }, { body: fingerprint, requireKey: true });
  }

  async function remove(request: IncomingMessage, response: ServerResponse, rawId: string, rawMediaId: string) {
    const me = await worker(request, response, 'write');
    if (!me) return;
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    if (!isCategoryId(rawId) || !isCategoryId(rawMediaId)) {
      return sendError(response, 404, 'not_found', 'Media not found.');
    }
    const categoryId = rawId.toLowerCase();
    const mediaId = rawMediaId.toLowerCase();
    await mediaReplay(request, response, me.id, `${categoryId}:remove:${mediaId}`,
      () => ({ run: () => offerings!.removeMedia(me.id, categoryId, mediaId) }),
      (removed) => {
        if (!removed) return sendError(response, 404, 'not_found', 'Media not found.');
        response.statusCode = 204;
        response.end();
      }, { body: null, requireKey: true });
  }

  return { list, save, upload, remove };
}
