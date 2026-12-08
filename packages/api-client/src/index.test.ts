import { expect, test } from 'vitest';

import { ApiError, getMe, type FetchLike } from '.';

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
