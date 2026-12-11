import { EXPO_PUSH_BATCH_SIZE, EXPO_PUSH_TIMEOUT_MS } from '@jeeker/shared';

import type { PushAdapter, PushMessage, PushResult } from './push';

const sendUrl = 'https://exp.host/--/api/v2/push/send';

type Ticket = { status?: string; details?: { error?: string } };

export class ExpoPushAdapter implements PushAdapter {
  constructor(private readonly accessToken?: string) {}

  async send(messages: readonly PushMessage[]): Promise<PushResult[]> {
    const results: PushResult[] = [];
    for (let offset = 0; offset < messages.length; offset += EXPO_PUSH_BATCH_SIZE) {
      const batch = messages.slice(offset, offset + EXPO_PUSH_BATCH_SIZE);
      results.push(...await this.sendBatch(batch));
    }
    return results;
  }

  private async sendBatch(batch: readonly PushMessage[]): Promise<PushResult[]> {
    try {
      const response = await fetch(sendUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.accessToken && { Authorization: `Bearer ${this.accessToken}` }),
        },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(EXPO_PUSH_TIMEOUT_MS),
      });
      if (response.ok) {
        const result = (await response.json()) as { data?: Ticket[] };
        if (Array.isArray(result.data) && result.data.length === batch.length) {
          return result.data.map((ticket) => {
            if (ticket?.status === 'ok') return 'accepted';
            if (ticket?.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
              return 'device_not_registered';
            }
            return 'failed';
          });
        }
      }
    } catch {
      // Network and response errors can contain request data. Return the failure without it.
    }
    return batch.map(() => 'failed');
  }
}

export function configuredPush(): PushAdapter | undefined {
  return process.env.PUSH_PROVIDER === 'expo'
    ? new ExpoPushAdapter(process.env.EXPO_ACCESS_TOKEN)
    : undefined;
}
