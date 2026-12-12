import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  can, VERIFICATION_IMAGE_LINK_SECONDS, VERIFICATION_REASON_MAX_LENGTH,
  type VerificationDecisionRequest, type VerificationDecisionResponse,
  type VerificationImageResponse, type VerificationQueueResponse,
} from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import type { StorageAdapter } from '../adapters/storage';
import { sendError, sendJson } from '../http';
import { createMutationReplay } from '../mutate';
import type { AdminVerificationRepository, VerificationKind, VerificationOutcome } from './verification.repository';

const permissions = { id_document: 'admin.verifications.decide', certificate: 'admin.certificates.decide' } as const;
type Result = VerificationOutcome | 'forbidden';

function parseDecision(body: unknown): VerificationDecisionRequest | string {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'body';
  const { decision, reason, ...extra } = body as Record<string, unknown>;
  const unexpected = Object.keys(extra)[0];
  if (unexpected !== undefined) return unexpected;
  if (decision === 'approve') return reason === undefined ? { decision } : 'reason';
  if (decision !== 'reject') return 'decision';
  const text = typeof reason === 'string' ? reason.trim() : '';
  return text && [...text].length <= VERIFICATION_REASON_MAX_LENGTH ? { decision, reason: text } : 'reason';
}

export function createAdminVerificationRoute(
  accounts: AccountService, verifications?: AdminVerificationRepository, storage?: StorageAdapter,
) {
  const replay = createMutationReplay<Result>((result) => result === 'approved' || result === 'rejected');

  return async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    const forbidden = () => sendError(response, 403, 'forbidden', 'Your staff account may not do this.');
    // ID documents and certificates share the queue. Each has its own permission and its own id space.
    const [, route, id, action] = path.match(/^\/v1\/admin\/(verifications|certificates)(?:\/([^/]+)\/(image|decision))?$/) ?? [];
    const kind: VerificationKind = route === 'certificates' ? 'certificate' : 'id_document';
    const permission = permissions[kind];
    if (!can(me, permission, {})) return forbidden();
    const expected = id ? (action === 'decision' ? 'POST' : 'GET') : 'GET';
    if (request.method !== expected) {
      response.setHeader('Allow', expected);
      return sendError(response, 405, 'method_not_allowed', `Use ${expected} for this endpoint.`);
    }
    if (!verifications) return sendError(response, 503, 'verifications_unavailable', 'Verification is unavailable.');
    const missing = () => sendError(response, 404, 'not_found', 'Verification not found.');
    // The queue is one list, under /verifications. Certificates are only reached by id.
    if (!id && kind === 'certificate') return missing();

    if (!id) {
      const body: VerificationQueueResponse = { verifications: await verifications.listPending(me.id) };
      return sendJson(response, 200, body);
    }
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return missing();
    // The conflict-of-interest rule: staff cannot act on a document they submitted.
    const owner = await verifications.ownerOf(me.id, id, kind);
    if (!owner) return missing();
    if (!can(me, permission, { ownerId: owner })) return forbidden();

    if (action === 'image') {
      if (!storage) return sendError(response, 503, 'storage_unavailable', 'Image storage is unavailable.');
      const storagePath = await verifications.storagePath(me.id, id, kind);
      if (!storagePath) return missing();
      // Never log or return the path. A storage failure falls through to the generic 500.
      const url = await storage.signedReadUrl(storagePath, VERIFICATION_IMAGE_LINK_SECONDS);
      const body: VerificationImageResponse = {
        url, expiresAt: new Date(Date.now() + VERIFICATION_IMAGE_LINK_SECONDS * 1000).toISOString(),
      };
      return sendJson(response, 200, body);
    }

    return replay(request, response, me.id, `verification.decide:${kind}:${id}`, (body) => {
      const input = parseDecision(body);
      if (typeof input === 'string') return { field: input };
      return { run: async () => (await verifications.decide(me.id, id, input, kind)) };
    }, (result) => {
      if (result === 'not_found') return missing();
      if (result === 'already_decided') return sendError(response, 409, result, 'This document was already decided.');
      if (result === 'forbidden') return forbidden();
      const body: VerificationDecisionResponse = { verification: { id, status: result } };
      return sendJson(response, 200, body);
    }, { requireKey: true });
  };
}
