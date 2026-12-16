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

  async exists(path: string, allVersions = false) {
    if (allVersions) return (await this.list(path)).includes(path);
    const [exists] = await this.bucket.file(path).exists();
    return exists;
  }

  async delete(path: string, allVersions = false) {
    if (allVersions) {
      const [versions] = await this.bucket.getFiles({ prefix: path, versions: true });
      for (const version of versions) {
        if (version.name === path) await version.delete({ ignoreNotFound: true });
      }
      return;
    }
    await this.bucket.file(path).delete({ ignoreNotFound: true });
  }

  async list(prefix: string) {
    const [files] = await this.bucket.getFiles({ prefix, versions: true });
    const [retained] = await this.bucket.getFiles({ prefix, softDeleted: true });
    return [...new Set([...files, ...retained].map((file) => file.name))];
  }

  async checkErasureAvailable(userId: string) {
    // An unsupported soft-deleted listing cannot prove that retained versions are absent.
    await this.bucket.getFiles({ prefix: `id-documents/${userId}/`, softDeleted: true, autoPaginate: false, maxResults: 1 });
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
