import { Buffer } from 'node:buffer';

import { Storage, type Bucket } from '@google-cloud/storage';

import type { StorageAdapter } from './storage';

class GcsStorageAdapter implements StorageAdapter {
  constructor(private readonly bucket: Bucket) {}

  async put(path: string, bytes: Uint8Array, contentType: string) {
    await this.bucket.file(path).save(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
      resumable: false,
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { contentType, cacheControl: 'private, no-store' },
    });
  }

  async exists(path: string) {
    const [exists] = await this.bucket.file(path).exists();
    return exists;
  }

  async delete(path: string) {
    await this.bucket.file(path).delete({ ignoreNotFound: true });
  }

  async signedReadUrl(path: string, ttlSeconds: number) {
    const [url] = await this.bucket.file(path).getSignedUrl({
      version: 'v4',
      action: 'read',
      expires: Date.now() + ttlSeconds * 1000,
    });
    return url;
  }
}

export function configuredStorage(): StorageAdapter | undefined {
  const { GCS_BUCKET_NAME, GOOGLE_CLOUD_PROJECT, GOOGLE_APPLICATION_CREDENTIALS } = process.env;
  if (!GCS_BUCKET_NAME) return undefined;
  const storage = new Storage({ projectId: GOOGLE_CLOUD_PROJECT, keyFilename: GOOGLE_APPLICATION_CREDENTIALS });
  return new GcsStorageAdapter(storage.bucket(GCS_BUCKET_NAME));
}
