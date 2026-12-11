export interface PushNotification {
  title: string;
  body?: string;
  data?: Record<string, unknown>;
}

export interface PushMessage extends PushNotification {
  to: string;
}

export type PushResult = 'accepted' | 'device_not_registered' | 'failed';

export interface PushAdapter {
  /** Results have the same order as messages. Acceptance does not confirm delivery. */
  send(messages: readonly PushMessage[]): Promise<PushResult[]>;
}
