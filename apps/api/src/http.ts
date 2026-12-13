import { Buffer } from 'node:buffer';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { denialReason, type Permission, type PermissionUser } from '@jeeker/shared';

export function sendError(
  response: ServerResponse,
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ error: { code, message, ...(details && { details }) } }));
}

export function sendRateLimited(
  response: ServerResponse,
  seconds: number,
  message: string,
  reason?: 'new_pin_required',
) {
  response.setHeader('Retry-After', String(seconds));
  sendError(response, 429, 'rate_limited', message, {
    retry_after_seconds: seconds,
    ...(reason && { reason }),
  });
}

/** The one place a refused can() becomes a 403: `id_not_verified` when ID verification is what is missing. */
export function sendDenied(
  response: ServerResponse,
  user: PermissionUser,
  message: string,
  details: { permission: Permission; level_required?: number },
) {
  const record = { ownerId: user.id, partyIds: [user.id] };
  sendError(response, 403, denialReason(user, details.permission, record), message, details);
}

export function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

/** Reads a small JSON body. Malformed or oversized input returns undefined. */
export async function readJson(request: IncomingMessage, maxBytes = 16 * 1024, emptyBody?: unknown): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxBytes) return undefined;
    chunks.push(chunk);
  }
  if (size === 0) return emptyBody;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return undefined;
  }
}
