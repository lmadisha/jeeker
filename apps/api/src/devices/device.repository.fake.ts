import type { DeviceRegistration } from '@jeeker/shared';

import type { DeviceRepository } from './device.repository';

export class InMemoryDeviceRepository implements DeviceRepository {
  private readonly devices = new Map<string, { userId: string; platform: DeviceRegistration['platform']; updatedAt: number }>();

  async register(userId: string, { token, platform }: DeviceRegistration) {
    this.devices.set(token, { userId, platform, updatedAt: Date.now() });
  }

  async remove(userId: string, token: string) {
    if (this.devices.get(token)?.userId === userId) this.devices.delete(token);
  }

  async list(userId: string) {
    return [...this.devices].filter(([, device]) => device.userId === userId).map(([token]) => token);
  }

  async prune(userId: string, tokens: string[]) {
    for (const token of tokens) await this.remove(userId, token);
  }
}
