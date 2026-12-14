import { createHash } from 'node:crypto';

import type { StorageAdapter } from './storage';

export class FakeStorageAdapter implements StorageAdapter {
  private readonly objects = new Map<string, { bytes: Uint8Array; contentType: string }>();

  async put(path: string, bytes: Uint8Array, contentType: string) {
    if (this.objects.has(path)) throw new Error('Object already exists.');
    this.objects.set(path, { bytes: Uint8Array.from(bytes), contentType });
  }

  async exists(path: string) {
    return this.objects.has(path);
  }

  async delete(path: string) {
    this.objects.delete(path);
  }

  async list(prefix: string) {
    return [...this.objects.keys()].filter((path) => path.startsWith(prefix));
  }

  async signedReadUrl(path: string, ttlSeconds: number) {
    const id = createHash('sha256').update(path).digest('hex');
    return `https://fake-storage.invalid/${id}?ttl=${ttlSeconds}`;
  }
}
