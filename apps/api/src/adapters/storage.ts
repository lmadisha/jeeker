export interface StorageAdapter {
  put(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  delete(path: string): Promise<void>;
  signedReadUrl(path: string, ttlSeconds: number): Promise<string>;
}
