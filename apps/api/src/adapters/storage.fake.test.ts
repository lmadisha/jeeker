import { expect, test } from 'vitest';

import { FakeStorageAdapter } from './storage.fake';

test('the in-memory storage adapter refuses to overwrite an object', async () => {
  const storage = new FakeStorageAdapter();
  const path = 'profile-photos/u1/photo.jpg';
  await storage.put(path, Uint8Array.of(1), 'image/jpeg');

  await expect(storage.put(path, Uint8Array.of(2), 'image/jpeg')).rejects.toThrow();
});

test('deleting a stored object frees the path and tolerates a missing object', async () => {
  const storage = new FakeStorageAdapter();
  const path = 'bookings/test/proof/photo.jpg';
  await storage.put(path, Uint8Array.of(1), 'image/jpeg');
  await storage.delete(path);
  await storage.delete(path);
  await expect(storage.put(path, Uint8Array.of(2), 'image/jpeg')).resolves.toBeUndefined();
});
