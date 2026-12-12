import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, ID_DOCUMENT_MAX_BYTES, type CertificatesResponse, type CertificateResponse } from '@jeeker/shared';

import { signedIn, type MeDeps } from '../accounts/routes';
import { sendError, sendJson } from '../http';
import { readImage } from '../image-upload';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import type { CertificateRepository, CertificateSubmission } from './certificate.repository';

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const missing = (response: ServerResponse) => sendError(response, 404, 'not_found', 'Certificate requirement not found.');

export function createCertificateRoutes(deps: MeDeps, certificates?: CertificateRepository) {
  const { storage } = deps;
  const replay = createMutationReplay<CertificateSubmission>((result) => typeof result !== 'string');

  return async function handle(request: IncomingMessage, response: ServerResponse, requirementId?: string) {
    const user = await signedIn(request, response, deps);
    if (!user) return;
    const permission = 'certificates.submit';
    const method = requirementId === undefined ? 'GET' : 'PUT';
    if (!can(user, permission, { ownerId: user.id }, method === 'GET' ? 'read' : 'write')) {
      return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission, level_required: 1,
      });
    }
    response.setHeader('Cache-Control', 'no-store');
    if (request.method !== method) {
      response.setHeader('Allow', method);
      return sendError(response, 405, 'method_not_allowed', `Use ${method} for this endpoint.`);
    }
    if (!certificates) return sendError(response, 503, 'certificates_unavailable', 'Certificates are unavailable.');
    if (requirementId === undefined) {
      const body: CertificatesResponse = { requirements: await certificates.list(user.id) };
      return sendJson(response, 200, body);
    }

    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    if (!uuid.test(requirementId)) return missing(response);
    if (!storage) return sendError(response, 503, 'storage_unavailable', 'Certificate storage is unavailable.');
    const image = await readImage(request, response, ID_DOCUMENT_MAX_BYTES, 'The certificate exceeds the size limit.');
    if (!image) return;
    const { bytes, format } = image;
    const id = requirementId.toLowerCase();
    const fingerprint = createHash('sha256').update(bytes).digest('hex');
    return replay(request, response, user.id, `certificate:${id}`, () => ({
      run: () => {
        const path = `certificates/${user.id}/${randomUUID()}`;
        return certificates.submit(user.id, id, path, () => storage.put(path, bytes, format.type));
      },
    }), (result) => {
      if (result === 'not_found') return missing(response);
      if (result === 'certificate_pending') return sendError(response, 409, result, 'A certificate is already pending.');
      if (result === 'certificate_approved') return sendError(response, 409, result, 'A certificate is already approved.');
      const body: CertificateResponse = { certificate: result };
      return sendJson(response, 201, body);
    }, { body: fingerprint, requireKey: true });
  };
}
