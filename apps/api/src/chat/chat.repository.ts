import { createHash } from 'node:crypto';

import type { ChatMessage, ChatMessages, ChatThreadSummary } from '@jeeker/shared';

export type ThreadRow = Omit<ChatThreadSummary, 'other'> & {
  other: Omit<ChatThreadSummary['other'], 'photo_url'> & { photo_path: string | null };
};
export type SendResult = ChatMessage | 'not_found' | 'thread_closed' | 'idempotency_conflict' | 'blocked';

export interface ChatRepository {
  findParty(userId: string, applicationId: string): Promise<boolean>;
  listThreads(userId: string): Promise<ThreadRow[]>;
  listMessages(userId: string, applicationId: string, after?: string): Promise<ChatMessages | 'invalid_cursor' | null>;
  sendMessage(userId: string, applicationId: string, body: string, key: string): Promise<SendResult>;
}

/** Derive the message ID from the actor and retry key so a lost response can be retried on another process. */
export function chatMessageId(userId: string, key: string): string {
  const hash = createHash('sha256').update(JSON.stringify([userId, key])).digest('hex');
  return [hash.slice(0, 8), hash.slice(8, 12), '8' + hash.slice(13, 16),
    '8' + hash.slice(17, 20), hash.slice(20, 32)].join('-');
}
