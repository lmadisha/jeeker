export interface StorageAdapter {
  put(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  exists(path: string, allVersions?: boolean): Promise<boolean>;
  delete(path: string, allVersions?: boolean): Promise<void>;
  /** Includes retained versions where the storage provider supports them. */
  list(prefix: string): Promise<string[]>;
  checkErasureAvailable?(userId: string): Promise<void>;
  signedReadUrl(path: string, ttlSeconds: number): Promise<string>;
}
