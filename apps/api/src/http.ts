import { Buffer } from 'node:buffer';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';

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
  reason?: 'new_pin_required' | 'too_many_codes' | 'sms_paused' | 'too_many_requests',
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

/**
 * Who is asking, for rate limits: the IPv4 address, the IPv6 /64, or `unknown`. A header is read only
 * when the deployment names one its proxy sets, and then only its last entry. Never log the result.
 */
export function clientAddress(request: IncomingMessage, header?: string) {
  const raw = header
    ? [request.headers[header.toLowerCase()]].flat().join(',').split(',').at(-1)
    : request.socket.remoteAddress;
  const address = raw?.trim().replace(/%.*$/, '') ?? '';
  const version = isIP(address);
  if (version !== 6) return version ? address : 'unknown';
  // URL writes every spelling of an IPv6 address the same way, in hex with one `::`.
  const [head = [], tail = []] = new URL(`http://[${address}]`).hostname.slice(1, -1)
    .split('::').map((part) => part.split(':').filter(Boolean));
  const groups = [...head, ...Array<string>(8 - head.length - tail.length).fill('0'), ...tail];
  if (groups.slice(0, 6).join(':') !== '0:0:0:0:0:ffff') return `${groups.slice(0, 4).join(':')}::/64`;
  return groups.slice(6).flatMap((group) => {
    const value = Number.parseInt(group, 16);
    return [value >> 8, value & 255];
  }).join('.');
}
