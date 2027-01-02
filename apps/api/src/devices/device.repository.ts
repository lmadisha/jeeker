import type { DeviceRegistration } from '@jeeker/shared';

export interface DeviceRepository {
  /** `session` is the digest of the session that registers, required so that no caller forgets it. */
  register(userId: string, device: DeviceRegistration, session: string | null): Promise<void>;
  remove(userId: string, token: string): Promise<void>;
  list(userId: string): Promise<string[]>;
  prune(userId: string, tokens: string[]): Promise<void>;
}
