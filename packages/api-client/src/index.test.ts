import { expect, test } from 'vitest';

import { ApiError, getMe, setRoles, type FetchLike } from '.';

const me = { id: 'u1', types: ['client'], level: 1, admin_level: null, suspended: false, permissions: {} };

test('getMe sends the bearer token and returns the body', async () => {
  let seen: { url: string; auth?: string } | undefined;
  const fetch: FetchLike = async (url, init) => {
    seen = { url, auth: init.headers.Authorization };
    return { ok: true, status: 200, json: async () => me };
  };
  expect(await getMe({ baseUrl: 'http://api', getToken: () => 't', fetch })).toEqual(me);
  expect(seen).toEqual({ url: 'http://api/v1/me', auth: 'Bearer t' });
});

test('getMe throws the API error', async () => {
  const fetch: FetchLike = async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: { code: 'unauthenticated', message: 'Sign in to continue.' } }),
  });
  await expect(getMe({ baseUrl: 'http://api', getToken: () => null, fetch })).rejects.toMatchObject({
    status: 401,
    code: 'unauthenticated',
  });
  await expect(getMe({ baseUrl: 'http://api', getToken: () => null, fetch })).rejects.toBeInstanceOf(ApiError);
});

test('setRoles posts the types with an idempotency key', async () => {
  let seen: { url: string; method: string; headers: Record<string, string>; body?: string } | undefined;
  const fetch: FetchLike = async (url, init) => {
    seen = { url, ...init };
    return { ok: true, status: 200, json: async () => me };
  };
  expect(await setRoles({ baseUrl: 'http://api', getToken: () => 't', fetch }, ['client', 'worker'], 'k1')).toEqual(me);
  expect(seen).toEqual({
    url: 'http://api/v1/me/roles',
    method: 'POST',
    headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json', 'Idempotency-Key': 'k1' },
    body: '{"types":["client","worker"]}',
  });
});
