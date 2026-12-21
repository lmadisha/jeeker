export function postEmail(
  fetch: typeof globalThis.fetch,
  url: string,
  headers: Record<string, string>,
  body: object,
  errorField: 'name' | 'code',
) {
  return postJson(fetch, url, headers, body, errorField);
}

export async function postJson(
  fetch: typeof globalThis.fetch,
  url: string,
  headers: Record<string, string>,
  body: object,
  errorField?: 'name' | 'code',
): Promise<void> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
    redirect: 'manual',
  }).catch(() => {
    throw new Error(errorField ? 'Email provider request failed' : 'Phone provider request failed');
  });
  if (response.ok) return;
  if (!errorField) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(String(response.status));
  }

  // Provider responses can echo request data. Only expose a bare snake_case code.
  const error = await response.json().catch(() => null) as Partial<Record<typeof errorField, unknown>> | null;
  const code = error?.[errorField];
  throw new Error(typeof code === 'string' && /^[a-z_]{1,64}$/.test(code)
    ? `${response.status} ${code}`
    : String(response.status));
}
