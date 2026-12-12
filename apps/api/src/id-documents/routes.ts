import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, ID_DOCUMENT_MAX_BYTES, type IdDocumentResponse } from '@jeeker/shared';

import { signedIn, type MeDeps } from '../accounts/routes';
import { sendError, sendJson } from '../http';
import { readImage } from '../image-upload';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import type { IdDocumentRepository, IdDocumentSubmission } from './id-document.repository';

const operation = 'id-document';

export function createIdDocumentRoute(deps: MeDeps, documents?: IdDocumentRepository) {
  const { storage } = deps;
  const replay = createMutationReplay<IdDocumentSubmission>((result) => typeof result !== 'string');

  return async function handle(request: IncomingMessage, response: ServerResponse) {
    const user = await signedIn(request, response, deps);
    if (!user) return;
    const read = request.method === 'GET';
    const permission = 'account.verify_id';
    if (!can(user, permission, { ownerId: user.id }, read ? 'read' : 'write')) {
      return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission, level_required: 1,
      });
    }
    response.setHeader('Cache-Control', 'no-store');
    if (!documents) return sendError(response, 503, 'id_documents_unavailable', 'ID verification is unavailable.');
    if (read) {
      const body: IdDocumentResponse = { idDocument: await documents.latest(user.id) };
      return sendJson(response, 200, body);
    }

    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    if (user.idVerified && !replay.has(request, user.id, operation)) {
      return sendError(response, 409, 'already_verified', 'Your ID is already verified.');
    }
    if (!storage) return sendError(response, 503, 'storage_unavailable', 'ID document storage is unavailable.');
    const image = await readImage(request, response, ID_DOCUMENT_MAX_BYTES, 'The ID document exceeds the size limit.');
    if (!image) return;
    const { bytes, format } = image;
    const fingerprint = createHash('sha256').update(bytes).digest('hex');
    return replay(request, response, user.id, operation, () => ({
      run: () => {
        const path = `id-documents/${user.id}/${randomUUID()}`;
        return documents.submit(user.id, path, async () => {
          try {
            await storage.put(path, bytes, format.type);
          } catch {
            throw new Error('ID document storage failed');
          }
        });
      },
    }), (result) => {
      if (result === 'already_verified') return sendError(response, 409, result, 'Your ID is already verified.');
      if (result === 'id_document_pending') return sendError(response, 409, result, 'An ID document is already pending.');
      const body: IdDocumentResponse = { idDocument: result };
      return sendJson(response, 201, body);
    }, { body: fingerprint, requireKey: true });
  };
}
