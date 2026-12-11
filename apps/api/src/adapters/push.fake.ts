import type { PushAdapter, PushMessage, PushResult } from './push';

export class FakePushAdapter implements PushAdapter {
  readonly messages: PushMessage[] = [];

  async send(messages: readonly PushMessage[]): Promise<PushResult[]> {
    this.messages.push(...messages);
    return messages.map(() => 'accepted');
  }
}
