import type { PushAdapter, PushNotification } from '../adapters/push';
import type { DeviceRepository } from './device.repository';

export function createNotifyUser(devices: DeviceRepository, push: PushAdapter) {
  return async function notifyUser(userId: string, notification: PushNotification): Promise<number> {
    const tokens = await devices.list(userId);
    if (tokens.length === 0) return 0;
    const results = await push.send(tokens.map((to) => ({ ...notification, to }))).catch(() => {
      console.error('Push provider request failed');
      return null;
    });
    if (!results) return 0;
    if (results.includes('failed')) console.error('Push provider rejected one or more notifications');
    const stale = tokens.filter((_, index) => results[index] === 'device_not_registered');
    if (stale.length) {
      await devices.prune(userId, stale).catch(() => console.error('Could not prune push devices'));
    }
    return results.filter((result) => result === 'accepted').length;
  };
}
