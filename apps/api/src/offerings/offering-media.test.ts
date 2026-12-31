import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import type { OfferingMedia, OfferingWithMedia, WorkerProfile } from '@jeeker/shared';
import { expect, test, vi } from 'vitest';

import { InMemoryUserRepository } from '../accounts/user.repository.fake';
import { FakeAuthAdapter } from '../adapters/auth.fake';
import { FakeStorageAdapter } from '../adapters/storage.fake';
import { InMemoryProfileRepository } from '../profiles/profile.repository.fake';
import { createApiServer } from '../server';
import { clipBox, expectNoUploadMetadata, jpeg as photo, jpegWithMetadata, makeClip } from '../testing/uploads';
import { InMemoryOfferingRepository } from './offering.repository.fake';

const category = '11111111-1111-4111-8111-111111111111';
const owner = '22222222-2222-4222-8222-222222222222';
const other = '33333333-3333-4333-8333-333333333333';
const client = '44444444-4444-4444-8444-444444444444';
const mediaPath = `/v1/me/offerings/${category}/media`;
const mp4Header = Buffer.from('\x00\x00\x00\x10ftypmp42\x00\x00\x00\x00', 'latin1');
const clip = makeClip();

interface Body {
  media: OfferingMedia;
  offerings: OfferingWithMedia[];
  profile: WorkerProfile;
  error: { code: string };
}

const json = async (response: Response) => (await response.json()) as Body;

async function setup(onTestFinished: (fn: () => void) => void) {
  const users = new InMemoryUserRepository([owner, other, client].map((id) => ({
    id, types: [id === client ? 'client' : 'worker'], idVerified: true,
    hasPayoutAccount: false, adminLevel: null, suspended: false, detailsComplete: true,
  })));
  const offerings = new InMemoryOfferingRepository([{ id: category, name: 'Mowing', needs_review: false }]);
  const storage = new FakeStorageAdapter();
  const input = {
    rate_cents: null, currency: 'ZAR', base_location: { lat: -33.92, lng: 18.42 },
    max_distance_km: 25, availability: { days: ['mon' as const] },
  };
  const profiles = new InMemoryProfileRepository(users, offerings.offerings);
  await offerings.save(owner, category, input);
  await offerings.save(other, category, input);
  const server = createApiServer({
    auth: new FakeAuthAdapter({ owner, other, client }), users, offerings, profiles, storage,
  }).listen(0, '127.0.0.1');
  onTestFinished(() => { server.closeAllConnections(); server.close(); });
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const request = (path: string, token: string, init?: RequestInit) =>
    fetch(base + path, { ...init, headers: { Authorization: `Bearer ${token}`, ...init?.headers } });
  const upload = (
    body: Uint8Array<ArrayBuffer> = photo, type = 'image/jpeg', key = randomUUID().toString(), token = 'owner', path = mediaPath,
  ) => request(path, token, {
    method: 'POST', body, headers: { 'Content-Type': type, 'Idempotency-Key': key },
  });
  const remove = (id: string, token = 'owner', key = randomUUID().toString()) =>
    request(`${mediaPath}/${id}`, token, { method: 'DELETE', headers: { 'Idempotency-Key': key } });
  return { request, upload, remove, storage, offerings };
}

test('checks offerings permission, the key and ownership before accepting a file', async ({ onTestFinished }) => {
  const { upload, remove } = await setup(onTestFinished);
  expect((await upload(photo, 'image/jpeg', 'key', 'client')).status).toBe(403);
  expect((await remove(randomUUID(), 'client')).status).toBe(403);
  expect((await upload(photo, 'image/jpeg', '')).status).toBe(422);
  expect((await upload(photo, 'image/jpeg', 'key', 'owner', `/v1/me/offerings/${randomUUID()}/media`)).status).toBe(404);
  expect((await remove(randomUUID())).status).toBe(404);
});

test('enforces the byte limits and rejects unknown bytes and mismatched Content-Type', async ({ onTestFinished }) => {
  const { upload } = await setup(onTestFinished);
  for (const [max, bytes, type] of [[4, photo, 'image/jpeg'], [12, clip, 'video/mp4']] as const) {
    const body = new Uint8Array(max * 1024 * 1024 + 1);
    body.set(bytes);
    const response = await upload(body, type);
    expect(response.status).toBe(413);
    expect((await json(response)).error.code).toBe('payload_too_large');
  }
  for (const [bytes, type] of [[clip, 'video/quicktime'], [photo, 'image/png'], [Uint8Array.of(1), 'video/mp4']] as const) {
    const response = await upload(bytes, type);
    expect(response.status).toBe(415);
    expect((await json(response)).error.code).toBe('unsupported_media_type');
  }
});

test('enforces 30 seconds on movie and track durations before persisting the clip', async ({ onTestFinished }) => {
  const { upload, storage } = await setup(onTestFinished);
  const put = vi.spyOn(storage, 'put');
  for (const file of [makeClip({ movieMilliseconds: 30_001 }), makeClip({ movieMilliseconds: 30_000, trackMilliseconds: 30_001 })]) {
    const response = await upload(file, 'video/mp4');
    expect(response.status).toBe(422);
    expect((await json(response)).error).toMatchObject({
      code: 'validation_failed', details: { field: 'clip_duration' },
    });
  }
  expect((await upload(Uint8Array.from(mp4Header), 'video/mp4')).status).toBe(415);
  const fragmented = Buffer.concat([clip, clipBox('moof')]);
  expect((await upload(fragmented, 'video/mp4')).status).toBe(415);
  expect(put).not.toHaveBeenCalled();
  expect((await upload(makeClip({ movieMilliseconds: 30_000 }), 'video/mp4')).status).toBe(201);
  expect(put).toHaveBeenCalledOnce();
});

test.for([['image/jpeg', photo.subarray(0, -1)], ['video/mp4', clip.subarray(0, -1)]] as const)(
  'refuses an offering upload of %s with a broken structure before storing it', async ([type, bytes], { onTestFinished }) => {
    const { upload, storage } = await setup(onTestFinished);
    const put = vi.spyOn(storage, 'put');
    const response = await upload(bytes, type);
    expect(response.status).toBe(415);
    expect((await json(response)).error.code).toBe('unsupported_media_type');
    expect(put).not.toHaveBeenCalled();
  },
);

test.for([
  ['video/quicktime', makeClip({ brand: 'qt  ' }), /\.mov$/, 'video/mp4'],
  ['image/jpeg', photo, /\.jpg$/, 'image/jpeg'],
] as const)(
  'stores an offering upload of %s with the expected extension and media type',
  async ([type, bytes, extension, storedType], { onTestFinished }) => {
    const { upload, storage } = await setup(onTestFinished);
    const put = vi.spyOn(storage, 'put');
    expect((await upload(bytes, type)).status).toBe(201);
    expect(put).toHaveBeenCalledOnce();
    const [path, , contentType] = put.mock.calls[0]!;
    expect(path).toMatch(extension);
    expect(contentType).toBe(storedType);
  },
);

test('stores an offering photo without its recorded metadata', async ({ onTestFinished }) => {
  const { upload, storage } = await setup(onTestFinished);
  const put = vi.spyOn(storage, 'put');
  expect((await upload(jpegWithMetadata())).status).toBe(201);
  expect(put).toHaveBeenCalledOnce();
  expectNoUploadMetadata(put.mock.calls[0]![1]);
});

test('stores an offering clip without metadata and replays the same clip and key', async ({ onTestFinished }) => {
  const { upload, storage } = await setup(onTestFinished);
  const put = vi.spyOn(storage, 'put');
  const bytes = makeClip({ metadata: true });
  const first = await upload(bytes, 'video/mp4', 'clip-replay');
  expect(first.status).toBe(201);
  const replay = await upload(bytes, 'video/mp4', 'clip-replay');
  expect(replay.status).toBe(201);
  expect(replay.headers.get('Idempotency-Replayed')).toBe('true');
  expect((await json(replay)).media).toEqual((await json(first)).media);
  expect(put).toHaveBeenCalledOnce();
  expectNoUploadMetadata(put.mock.calls[0]![1]);
});

test('uploads and replays, lists signed media in order, and removes only the owner’s row', async ({ onTestFinished }) => {
  const { request, upload, remove, storage, offerings } = await setup(onTestFinished);
  const put = vi.spyOn(storage, 'put');
  const deleteObject = vi.spyOn(storage, 'delete');
  const first = await upload(photo, 'image/jpeg', 'repeat');
  expect(first.status).toBe(201);
  const { media: image } = await json(first);
  expect(image).toMatchObject({ kind: 'photo', url: expect.stringMatching(/ttl=600$/) });
  const replay = await upload(photo, 'image/jpeg', 'repeat');
  expect(replay.status).toBe(201);
  expect(replay.headers.get('Idempotency-Replayed')).toBe('true');
  expect((await json(replay)).media).toEqual(image);
  expect((await upload(clip, 'video/mp4', 'repeat')).status).toBe(409);

  const second = await upload(clip, 'video/mp4');
  expect(second.status).toBe(201);
  const { media: video } = await json(second);
  expect(video).toMatchObject({ kind: 'clip', url: expect.stringMatching(/ttl=600$/) });
  expect(put).toHaveBeenCalledTimes(2);
  expect((await json(await request('/v1/me/offerings', 'owner'))).offerings[0]?.media).toEqual([image, video]);
  const profile = () => request(`/v1/workers/${owner}/profile`, 'client').then(json);
  expect((await profile()).profile.offerings[0]?.media).toEqual([image, video]);
  offerings.offerings[0]!.is_active = false;
  expect((await profile()).profile.offerings).toEqual([]);
  offerings.offerings[0]!.is_active = true;

  expect((await remove(image.id, 'other')).status).toBe(404);
  expect((await remove(image.id, 'owner', 'delete')).status).toBe(204);
  expect((await remove(image.id, 'owner', 'delete')).status).toBe(204);
  expect((await remove(image.id)).status).toBe(404);
  expect(deleteObject).not.toHaveBeenCalled();
  expect((await profile()).profile.offerings[0]?.media).toEqual([video]);

  const third = await upload();
  expect(third.status).toBe(201);
  const { media: visible } = await json(third);
  const sign = storage.signedReadUrl.bind(storage);
  const clipPath = put.mock.calls[1]![0];
  vi.spyOn(storage, 'signedReadUrl').mockImplementation(async (path, ttl) => {
    if (path === clipPath) throw new Error('cannot sign this item');
    return sign(path, ttl);
  });
  expect((await profile()).profile.offerings[0]?.media).toEqual([visible]);
  expect((await json(await request('/v1/me/offerings', 'owner'))).offerings[0]?.media).toEqual([visible]);
});

test('concurrent uploads cannot exceed eight items or write an extra object', async ({ onTestFinished }) => {
  const { upload, storage } = await setup(onTestFinished);
  const put = vi.spyOn(storage, 'put');
  const responses = await Promise.all(Array.from({ length: 9 }, () => upload()));
  expect(responses.filter((r) => r.status === 201)).toHaveLength(8);
  const limited = responses.find((r) => r.status === 409);
  expect(limited).toBeDefined();
  expect((await json(limited!)).error.code).toBe('media_limit_reached');
  expect(put).toHaveBeenCalledTimes(8);
});

test('a retry after signing fails reuses the stored object and row', async ({ onTestFinished }) => {
  const { request, storage, upload } = await setup(onTestFinished);
  const put = vi.spyOn(storage, 'put');
  vi.spyOn(storage, 'signedReadUrl').mockRejectedValueOnce(new Error('cannot sign'));
  expect((await upload(photo, 'image/jpeg', 'sign-retry')).status).toBe(500);
  const retry = await upload(photo, 'image/jpeg', 'sign-retry');
  expect(retry.status).toBe(201);
  expect(retry.headers.get('Idempotency-Replayed')).toBe('true');
  expect(put).toHaveBeenCalledTimes(1);
  expect((await json(await request('/v1/me/offerings', 'owner'))).offerings[0]?.media).toEqual([
    (await json(retry)).media,
  ]);
});
