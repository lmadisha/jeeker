import type { MeResponse } from '@jeeker/shared';

/** The slice of `fetch` the client uses, so it runs on a phone, in a browser and in tests. */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string> },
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

export async function getMe({ baseUrl, getToken, fetch: doFetch }: ClientOptions): Promise<MeResponse> {
  const send = doFetch ?? (globalThis as unknown as { fetch: FetchLike }).fetch;
  const token = await getToken();
  const response = await send(`${baseUrl}/v1/me`, {
    method: 'GET',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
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
