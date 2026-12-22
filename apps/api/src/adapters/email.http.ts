export async function postEmail(
  fetch: typeof globalThis.fetch,
  url: string,
  headers: Record<string, string>,
  body: object,
) {
  await postJson(fetch, url, headers, body, true);
}

export async function postJson(
  fetch: typeof globalThis.fetch,
  url: string,
  headers: Record<string, string>,
  body: object | URLSearchParams,
  email = false,
): Promise<Response> {
  const form = body instanceof URLSearchParams;
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
    body: form ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
    redirect: 'manual',
  }).catch(() => {
    throw new Error(email ? 'Email provider request failed' : 'Phone provider request failed');
  });
  if (response.ok) return response;
  if (!email) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(String(response.status));
  }

  // Provider responses can echo request data. Only expose a bare snake_case code.
  const error = await response.json().catch(() => null) as { name?: unknown } | null;
  const code = error?.name;
  throw new Error(typeof code === 'string' && /^[a-z_]{1,64}$/.test(code)
    ? `${response.status} ${code}`
    : String(response.status));
}
