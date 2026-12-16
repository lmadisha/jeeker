import { CHAT_MESSAGE_MAX_CHARS, CHAT_MESSAGES_LIMIT, type ChatMessage } from '@jeeker/shared';

import { cachedChatCursor, type ChatPage } from './offline-cache';

const timers = globalThis as unknown as {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
};

/** Schedule the next fetch after the current one finishes. A full page can be followed immediately. */
export function watchChat(load: (active: () => boolean) => Promise<boolean | void>, seconds: number) {
  let visible = true;
  let timer: unknown;
  async function tick() {
    try {
      const more = await load(() => visible);
      if (visible) timer = timers.setTimeout(() => void tick(), more ? 0 : seconds * 1000);
    } catch {
      if (visible) timer = timers.setTimeout(() => void tick(), seconds * 1000);
    }
  }
  void tick();
  return () => {
    visible = false;
    timers.clearTimeout(timer);
  };
}

export interface ChatThreadState {
  me?: string;
  otherId?: string;
  messages?: ChatMessage[];
  writable?: boolean;
  error?: string;
  pending?: { key: string; body: string; error?: string };
}

interface ChatThreadActions {
  identify(): Promise<string>;
  list(after?: string): Promise<ChatPage>;
  send(body: string, key: string): Promise<ChatMessage | undefined>;
  newKey(): string;
  errorCode(error: unknown): string;
  update(state: ChatThreadState): void;
}

export function createChatThread({ identify, list, send, newKey, errorCode, update }: ChatThreadActions) {
  let state: ChatThreadState = {};
  let cursor: string | undefined;
  const received = new Map<string, ChatMessage>();

  function publish(change: Partial<ChatThreadState>) {
    state = { ...state, ...change };
    update(state);
  }

  function merge(messages: ChatMessage[]) {
    for (const message of messages) received.set(message.id, message);
    return [...received.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  }

  function clearForAccessError(code: string) {
    if (!['not_found', 'unauthenticated', 'permission_denied'].includes(code)) return false;
    received.clear();
    cursor = undefined;
    publish({ otherId: undefined, messages: undefined, writable: undefined, pending: undefined, error: code });
    return true;
  }

  async function refresh(active: () => boolean) {
    try {
      const me = state.me ?? await identify();
      if (!active()) return;
      const page = await list(cursor);
      if (!active()) return;
      const cachedCursor = page[cachedChatCursor];
      cursor = (cachedCursor === undefined ? page.messages.at(-1)?.id : cachedCursor) ?? cursor;
      const messages = page.messages.length || !state.messages ? merge(page.messages) : state.messages;
      if (messages !== state.messages || page.writable !== state.writable || page.other_id !== state.otherId || state.error) {
        publish({ me, otherId: page.other_id, messages, writable: page.writable, error: undefined });
      }
      return cachedCursor === undefined && page.messages.length === CHAT_MESSAGES_LIMIT;
    } catch (error) {
      if (!active()) return;
      const code = errorCode(error);
      if (code === 'network_error' && state.messages) return;
      if (!clearForAccessError(code)) publish({ error: code });
    }
  }

  async function deliver(pending: NonNullable<ChatThreadState['pending']>) {
    publish({ pending: { ...pending, error: undefined } });
    try {
      const message = await send(pending.body, pending.key);
      if (state.pending?.key === pending.key) {
        publish({ ...(message && { messages: merge([message]) }), pending: undefined });
      }
    } catch (error) {
      if (state.pending?.key !== pending.key) return;
      const code = errorCode(error);
      if (!clearForAccessError(code)) publish({
        pending: { ...pending, error: code },
        ...(code === 'thread_closed' && { writable: false }),
      });
    }
  }

  return {
    refresh,
    accept(message: ChatMessage) {
      if (received.has(message.id)) return;
      // Before the first load, keep it for refresh() to merge into the initial page.
      if (!state.messages) received.set(message.id, message);
      else publish({ messages: merge([message]) });
    },
    send(value: string) {
      const body = value.trim();
      if (!state.writable || state.pending || !body || [...body].length > CHAT_MESSAGE_MAX_CHARS) return false;
      void deliver({ body, key: newKey() });
      return true;
    },
    retry() {
      if (state.writable && state.pending?.error) void deliver(state.pending);
    },
  };
}
