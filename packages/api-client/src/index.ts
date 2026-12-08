import type { MeResponse, UserType } from '@jeeker/shared';

/** The slice of `fetch` the client uses, so it runs on a phone, in a browser and in tests. */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface ClientOptions {
  baseUrl: string;
  /** The sign-in provider's access token. */
  getToken: () => Promise<string | null> | string | null;
  fetch?: FetchLike;
}

/** An error response in the shape from docs/api.md. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

async function request(
  { baseUrl, getToken, fetch: doFetch }: ClientOptions,
  method: string,
  path: string,
  extra: { headers?: Record<string, string>; body?: string } = {},
): Promise<MeResponse> {
  const send = doFetch ?? (globalThis as unknown as { fetch: FetchLike }).fetch;
  const token = await getToken();
  const response = await send(`${baseUrl}${path}`, {
    method,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...extra.headers },
    ...(extra.body !== undefined && { body: extra.body }),
  });
  const body = (await response.json().catch(() => null)) as
    | MeResponse
    | { error?: { code?: string; message?: string; details?: Record<string, unknown> } }
    | null;
  if (!response.ok) {
    const error = body && 'error' in body ? body.error : undefined;
    throw new ApiError(response.status, error?.code ?? 'unknown', error?.message ?? 'Request failed.', error?.details);
  }
  return body as MeResponse;
}

export const getMe = (options: ClientOptions) => request(options, 'GET', '/v1/me');

/** Sets the user's types. Pass the same `idempotencyKey` when retrying the same choice. */
export const setRoles = (options: ClientOptions, types: UserType[], idempotencyKey: string) =>
  request(options, 'POST', '/v1/me/roles', {
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ types }),
  });

/** A fresh key for one user action. Reuse it only to retry that same action. */
export const newIdempotencyKey = () =>
  (globalThis as { crypto?: { randomUUID?: () => string } }).crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
