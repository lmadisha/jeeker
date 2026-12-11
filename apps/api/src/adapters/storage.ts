export interface StorageAdapter {
  put(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  delete(path: string): Promise<void>;
  signedReadUrl(path: string, ttlSeconds: number): Promise<string>;
}
