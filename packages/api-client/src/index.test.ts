import { expect, test } from 'vitest';

import { ApiError, getMe, listCategories, postJob, resumeCheckout, setRoles, updateDetails, type FetchLike, createSession, requestPin } from '.';

const me = { id: 'u1', types: ['client'], level: 1, admin_level: null, suspended: false, details_complete: true, permissions: {} };
type SeenRequest = { url: string } & Parameters<FetchLike>[1];

test('getMe sends the bearer token and returns the body', async () => {
  let seen: { url: string; auth?: string } | undefined;
  const fetch: FetchLike = async (url, init) => {
    seen = { url, auth: init.headers.Authorization };
    return { ok: true, status: 200, json: async () => ({ ...me, photo_url: null }) };
  };
  expect(await getMe({ baseUrl: 'http://api', getToken: () => 't', fetch })).toEqual({ ...me, photo_url: null });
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
  let seen: SeenRequest | undefined;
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

function recorder(status: number, body: unknown) {
  const seen: SeenRequest[] = [];
  const fetch: FetchLike = async (url, init) => {
    seen.push({ url, ...init });
    return { ok: status < 400, status, json: async () => body };
  };
  return { seen, fetch };
}

test('requestPin posts the phone with an idempotency key and resolves on 202', async () => {
  const { seen, fetch } = recorder(202, null);
  await requestPin({ baseUrl: 'http://api', fetch }, '+27821234567', 'key-1');
  expect(seen[0]).toMatchObject({ url: 'http://api/v1/auth/pin', method: 'POST' });
  expect(seen[0]?.headers).toMatchObject({ 'Content-Type': 'application/json', 'Idempotency-Key': 'key-1' });
  expect(seen[0]?.body).toBe(JSON.stringify({ phone: '+27821234567' }));
});

test('requestPin makes a key when none is given', async () => {
  const { seen, fetch } = recorder(202, null);
  await requestPin({ baseUrl: 'http://api', fetch }, '+27821234567');
  expect(seen[0]?.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
});

test('createSession returns the token', async () => {
  const { seen, fetch } = recorder(200, { token: 'abc' });
  expect(await createSession({ baseUrl: 'http://api', fetch }, '+27821234567', '123456')).toEqual({ token: 'abc' });
  expect(seen[0]?.body).toBe(JSON.stringify({ phone: '+27821234567', pin: '123456' }));
});

test('sign-in calls throw the API error with its details', async () => {
  const { fetch } = recorder(429, { error: { code: 'pin_resend_too_soon', message: 'x', details: { retry_after_seconds: 12 } } });
  await expect(requestPin({ baseUrl: 'http://api', fetch }, '+27821234567')).rejects.toMatchObject({
    status: 429,
    code: 'pin_resend_too_soon',
    details: { retry_after_seconds: 12 },
  });
});

test('a network failure becomes ApiError network_error', async () => {
  const fetch: FetchLike = async () => {
    throw new TypeError('Network request failed');
  };
  await expect(requestPin({ baseUrl: 'http://api', fetch }, '+27821234567')).rejects.toMatchObject({
    status: 0,
    code: 'network_error',
  });
});

test('updateDetails patches snake_case details with an idempotency key and surfaces the 422 reason', async () => {
  let seen: SeenRequest | undefined;
  const ok: FetchLike = async (url, init) => {
    seen = { url, ...init };
    return { ok: true, status: 200, json: async () => me };
  };
  const options = { baseUrl: 'http://api', getToken: () => 't' };
  const details = { firstName: 'Thandi', surname: 'Nkosi', dateOfBirth: '2000-05-17' };
  expect(await updateDetails({ ...options, fetch: ok }, details, 'k1')).toEqual(me);
  expect(seen).toEqual({
    url: 'http://api/v1/me',
    method: 'PATCH',
    headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json', 'Idempotency-Key': 'k1' },
    body: '{"first_name":"Thandi","surname":"Nkosi","date_of_birth":"2000-05-17"}',
  });
  const under: FetchLike = async () => ({
    ok: false,
    status: 422,
    json: async () => ({ error: { code: 'validation_failed', message: 'x', details: { field: 'date_of_birth', reason: 'under_minimum_age' } } }),
  });
  await expect(updateDetails({ ...options, fetch: under }, details, 'k2')).rejects.toMatchObject({
    status: 422,
    details: { field: 'date_of_birth', reason: 'under_minimum_age' },
  });
});

test('listCategories gets the list with the bearer token', async () => {
  const categories = [{ id: 'c1', name: 'Event setup', needs_review: false }];
  const { seen, fetch } = recorder(200, { categories });
  expect(await listCategories({ baseUrl: 'http://api', getToken: () => 't', fetch })).toEqual(categories);
  expect(seen[0]).toMatchObject({ url: 'http://api/v1/categories', method: 'GET', headers: { Authorization: 'Bearer t' } });
});

const input = {
  category_id: 'c1',
  title: 'Set out tables',
  description: 'Twenty tables.',
  starts_at: '2030-01-01T08:00:00.000Z',
  location: { lat: -33.92, lng: 18.42 },
  address: '1 Fictional Road',
  price_cents: 25000,
  currency: 'ZAR' as const,
  workers_needed: 2,
};

test('postJob posts the job with the key and returns the saved job', async () => {
  const saved = { ...input, id: 'j1', status: 'open', created_at: '2030-01-01T00:00:00.000Z' };
  const { seen, fetch } = recorder(201, saved);
  expect(await postJob({ baseUrl: 'http://api', getToken: () => 't', fetch }, input, 'k1')).toEqual(saved);
  expect(seen[0]).toMatchObject({
    url: 'http://api/v1/jobs',
    method: 'POST',
    headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json', 'Idempotency-Key': 'k1' },
  });
  expect(seen[0]?.body).toBe(JSON.stringify(input));
});

test('postJob throws the field from a 422', async () => {
  const { fetch } = recorder(422, { error: { code: 'validation_failed', message: 'x', details: { field: 'price_cents' } } });
  await expect(postJob({ baseUrl: 'http://api', getToken: () => 't', fetch }, input, 'k1')).rejects.toMatchObject({
    status: 422,
    details: { field: 'price_cents' },
  });
});

test('resumeCheckout sends the token and idempotency key and returns the checkout URL', async () => {
  const body = { checkout_url: 'https://payments.example.test/session' };
  const { seen, fetch } = recorder(200, body);
  const client = { baseUrl: 'http://api', getToken: () => 't', fetch };
  expect(await resumeCheckout(client, 'booking/id', 'retry-key')).toEqual(body);
  expect(seen[0]).toEqual({
    url: 'http://api/v1/bookings/booking%2Fid/checkout',
    method: 'POST',
    headers: { Authorization: 'Bearer t', 'Idempotency-Key': 'retry-key' },
  });
  await resumeCheckout(client, 'booking/id');
  expect(seen[1]?.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
});
