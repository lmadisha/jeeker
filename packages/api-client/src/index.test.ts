import { expect, test, vi } from 'vitest';

import { ApiError, canSendAgain, createEmailEditor, getMe, hireApplication, listCategories, postJob, markDone, resumeCheckout, uploadProofPhoto, setRoles, updateDetails, type FetchLike, createSession, keyPerRequest, requestPin, getWorkerProfile, socialProviders, startSocialSignIn, finishSocialSignIn, googleNonce, exchangeGoogleToken, me as ownAccount, setOfflineSession } from '.';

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
  const { fetch } = recorder(429, { error: { code: 'rate_limited', message: 'x', details: { retry_after_seconds: 12 } } });
  await expect(requestPin({ baseUrl: 'http://api', fetch }, '+27821234567')).rejects.toMatchObject({
    status: 429,
    code: 'rate_limited',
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
  await updateDetails({ ...options, fetch: ok }, { firstName: 'Thandiwe', surname: 'Nkosi' }, 'names');
  expect(seen?.body).toBe('{"first_name":"Thandiwe","surname":"Nkosi"}');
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

test('listCategories gets category requirements with the bearer token', async () => {
  const categories = [
    { id: 'c1', name: 'Event setup', needs_review: false, requirements: ['First aid', 'Safety certificate'] },
    { id: 'c2', name: 'Other', needs_review: true, requirements: [] },
  ];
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

test('hire and resume send return_to only when given', async () => {
  const { seen, fetch } = recorder(200, { checkout_url: 'https://payments.example.test/session' });
  const client = { baseUrl: 'http://api', getToken: () => 't', fetch };
  await hireApplication(client, 'app-id', 'k');
  await hireApplication(client, 'app-id', 'k', 'app');
  await resumeCheckout(client, 'b', 'k', 'app');
  expect(seen[0]?.body).toBeUndefined();
  expect(seen[1]?.body).toBe('{"return_to":"app"}');
  expect(seen[2]?.body).toBe('{"return_to":"app"}');
  expect(seen[2]?.headers['Content-Type']).toBe('application/json');
});

test('booking completion sends keys and proof bytes to the booking routes', async () => {
  const seen: SeenRequest[] = [];
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  const booking = { id: 'booking/id', status: 'marked_done' };
  const photo = { id: 'photo' };
  const fetch: FetchLike = async (url, init) => {
    seen.push({ url, ...init });
    return { ok: true, status: 200, json: async () => init.body ? photo : { booking } };
  };
  const client = { baseUrl: 'http://api', getToken: () => 'session', fetch };
  expect(await markDone(client, booking.id, 'completion-key')).toEqual(booking);
  expect(await uploadProofPhoto(client, booking.id, { arrayBuffer: async () => bytes }, 'image/png', 'photo-key')).toEqual(photo);
  expect(seen).toEqual([
    { url: 'http://api/v1/bookings/booking%2Fid/mark-done', method: 'POST',
      headers: { Authorization: 'Bearer session', 'Idempotency-Key': 'completion-key' } },
    { url: 'http://api/v1/bookings/booking%2Fid/proof-photos', method: 'POST', body: bytes,
      headers: { Authorization: 'Bearer session', 'Idempotency-Key': 'photo-key', 'Content-Type': 'image/png' } },
  ]);
});

test('proof photo upload rejects an oversized file before reading or sending it', async () => {
  const unexpected = () => { throw new Error('An oversized file must be rejected locally.'); };
  const options = { baseUrl: 'http://api', getToken: () => 'session', fetch: unexpected };
  const oversized = { size: 4 * 1024 * 1024 + 1, arrayBuffer: unexpected };
  await expect(uploadProofPhoto(options, 'booking', oversized, 'image/png')).rejects.toMatchObject({
    status: 413,
    code: 'payload_too_large',
  });
});

test('getWorkerProfile reads the profile from the worker route', async () => {
  let seen: { url: string; auth?: string } | undefined;
  const fetch: FetchLike = async (url, init) => {
    seen = { url, auth: init.headers.Authorization };
    return { ok: true, status: 200, json: async () => ({ profile: { id: 'w 1' } }) };
  };
  expect(await getWorkerProfile({ baseUrl: 'http://api', getToken: () => 't', fetch }, 'w 1')).toEqual({ id: 'w 1' });
  expect(seen).toEqual({ url: 'http://api/v1/workers/w%201/profile', auth: 'Bearer t' });
});

test('device mutations use authenticated requests, replay keys and an encoded device path', async () => {
  const { registerDevice, unregisterDevice, sendTestPush } = await import('.');
  const { seen, fetch } = recorder(200, { sent: 1 });
  const options = { baseUrl: 'http://api', getToken: () => 'session', fetch };
  const device = { token: 'ExpoPushToken[device]', platform: 'android' as const };
  await registerDevice(options, device, 'register');
  await unregisterDevice(options, device.token, 'remove');
  expect(await sendTestPush(options, 'test')).toEqual({ sent: 1 });
  expect(seen).toMatchObject([
    { method: 'PUT', url: 'http://api/v1/me/devices', body: JSON.stringify(device),
      headers: { Authorization: 'Bearer session', 'Idempotency-Key': 'register' } },
    { method: 'DELETE', url: 'http://api/v1/me/devices/ExpoPushToken%5Bdevice%5D',
      headers: { Authorization: 'Bearer session', 'Idempotency-Key': 'remove' } },
    { method: 'POST', url: 'http://api/v1/me/devices/test',
      headers: { Authorization: 'Bearer session', 'Idempotency-Key': 'test' } },
  ]);
});

test('payout account calls use the authenticated route and a replay key, never the token', async () => {
  const { getPayoutAccount, savePayoutAccount } = await import('.');
  const { seen, fetch } = recorder(200, { exists: true, updatedAt: null });
  const options = { baseUrl: 'http://api', getToken: () => 'session', fetch };
  const input = { accountHolder: 'Thandi Test', bankCode: '250655', accountNumber: '62012345678', accountType: 'savings' as const };
  await getPayoutAccount(options);
  await savePayoutAccount(options, input, 'save-1');
  expect(seen).toMatchObject([
    { method: 'GET', url: 'http://api/v1/me/payout-account', headers: { Authorization: 'Bearer session' } },
    { method: 'POST', url: 'http://api/v1/me/payout-account', body: JSON.stringify(input),
      headers: { Authorization: 'Bearer session', 'Idempotency-Key': 'save-1' } },
  ]);
});

test('keyPerRequest keeps one key while the request is unchanged', () => {
  const keyFor = keyPerRequest();
  const first = keyFor({ email: 'a@example.net' }, '123456');
  expect(keyFor({ email: 'a@example.net' }, '123456')).toBe(first);
  const other = keyFor({ email: 'a@example.net' }, '654321');
  expect(other).not.toBe(first);
  expect(keyFor({ email: 'a@example.net' }, '123456')).not.toBe(first);
});

test('the email editor delays resend after a locked check', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
  try {
    const { fetch } = recorder(429, {
      error: { code: 'rate_limited', details: { reason: 'new_pin_required', retry_after_seconds: 480 } },
    });
    const editor = createEmailEditor({ baseUrl: 'http://api', getToken: () => 't', fetch }, 'change', {
      email: null, email_verified: false, suspended: false, pendingEmail: 'next@example.net',
    });
    editor.setPin('123456');
    expect(await editor.verify()).toBe(false);
    expect(editor.snapshot()).toMatchObject({ error: 'new_pin_required', resendAt: 1_480_000 });
  } finally {
    now.mockRestore();
  }
});

test.each([
  ['an empty body', async () => { throw new SyntaxError('empty'); }],
  ['a page', async () => JSON.parse('<html>Too many requests</html>')],
  ['another code', async () => ({ error: { code: 'firewall_blocked', message: 'Blocked.' } })],
])('a 429 with %s is rate_limited', async (_name, json) => {
  const fetch: FetchLike = async () => ({ ok: false, status: 429, json });
  await expect(getMe({ baseUrl: 'http://api', getToken: () => 't', fetch })).rejects.toMatchObject({
    status: 429, code: 'rate_limited',
  });
});

test.each([0, 429, 500, 503])('the same request may go again after status %i', (status) => {
  expect(canSendAgain({ status })).toBe(true);
});

test.each([undefined, 401, 409, 422])('the same request may not go again after status %s', (status) => {
  expect(canSendAgain({ status })).toBe(false);
});

test('the email editor keeps its key after too many changes, and starts no countdown', async () => {
  const keys: string[] = [];
  const editor = createEmailEditor({ baseUrl: 'http://api', getToken: () => 't', fetch: async (_url, init) => {
    keys.push(init.headers['Idempotency-Key']!);
    return { ok: false, status: 429, json: async () => ({ error: {
      code: 'rate_limited', message: 'x', details: { reason: 'too_many_requests', retry_after_seconds: 30 },
    } }) };
  } }, 'change', { ...me, email: null, email_verified: false } as unknown as Parameters<typeof createEmailEditor>[2]);
  editor.setEmail('next@example.net');
  await editor.save();
  await editor.save();
  expect(keys[1]).toBe(keys[0]);
  expect(editor.snapshot()).toMatchObject({ error: 'rate_limited', resendAt: 0, step: 'address' });
});

test('the Google sign-in calls send what the API reads', async () => {
  const { seen, fetch } = recorder(200, { providers: ['google'] });
  const options = { baseUrl: 'http://api', fetch };
  const ticket = { ticket: 't', verifier: 'v' };
  expect(await socialProviders(options)).toEqual({ providers: ['google'] });
  await startSocialSignIn(options, 'c', 'k1');
  await finishSocialSignIn(options, ticket, 'k2');
  await ownAccount.social.add({ ...options, getToken: () => 'jk_session' }, ticket, 'k3');
  await googleNonce(options);
  await exchangeGoogleToken(options, { id_token: 'i', state: 's' }, 'k4');
  expect(seen.map(({ method, url, body, headers }) => [method, url, body, headers['Idempotency-Key'], headers.Authorization])).toEqual([
    ['GET', 'http://api/v1/auth/social', undefined, undefined, undefined],
    ['POST', 'http://api/v1/auth/social/google/start', '{"challenge":"c"}', 'k1', undefined],
    ['POST', 'http://api/v1/auth/social/session', JSON.stringify(ticket), 'k2', undefined],
    ['POST', 'http://api/v1/me/social', JSON.stringify(ticket), 'k3', 'Bearer jk_session'],
    ['GET', 'http://api/v1/auth/social/google/nonce', undefined, undefined, undefined],
    ['POST', 'http://api/v1/auth/social/google/token', '{"id_token":"i","state":"s"}', 'k4', undefined],
  ]);
});

test.each([false, true])('after removing Google the saved copy of the account names no way to sign in (answer lost: %s)', async (answerLost) => {
  const storage = { read: () => null, write: () => {}, clear: () => {} };
  setOfflineSession({ token: 'jk_session', scope: `google-removal-${answerLost}` }, storage);
  let lost = false;
  const copies: Awaited<ReturnType<typeof getMe>>[] = [];
  const fetch: FetchLike = async (_url, init) => {
    if (init.method === 'DELETE') {
      // What the app would show if it is closed now and opened again without a connection.
      lost = true;
      copies.push(await getMe(options));
      // The phone comes back to the front and reads the account, just before Google is gone.
      lost = false;
      await getMe(options);
      lost = answerLost;
    }
    if (lost) throw new TypeError('lost');
    return init.method === 'DELETE' ? { ok: true, status: 204, json: async () => { throw new SyntaxError(); } }
      : { ok: true, status: 200, json: async () => ({ ...me, social_providers: ['google'] }) };
  };
  const options = { baseUrl: 'http://api', getToken: () => 'jk_session', fetch };
  await getMe(options);
  const removal = ownAccount.social.remove(options, 'google');
  await (answerLost ? expect(removal).rejects.toMatchObject({ status: 0 }) : removal);
  lost = true;
  copies.push(await getMe(options));
  expect(copies.map(({ id, social_providers }) => [id, social_providers])).toEqual([['u1', undefined], ['u1', undefined]]);
  setOfflineSession(null, storage);
});
