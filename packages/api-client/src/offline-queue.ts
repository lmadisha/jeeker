import { CHAT_MESSAGE_MAX_CHARS, MAX_APPLICATION_NOTE_LENGTH, type Booking, type ChatMessage } from '@jeeker/shared';

type WriteReference = { key: string; target: string };
export type OfflineWrite = WriteReference & (
  | { kind: 'apply'; note: string }
  | { kind: 'sendMessage'; body: string }
  | { kind: 'markDone' }
);

type Waiting = OfflineWrite & { state: 'waiting'; addedAt: number };
type Refused = WriteReference & { kind: OfflineWrite['kind']; state: 'refused'; code: string; reason?: string };
export type Sent = WriteReference & (
  | { kind: 'apply'; applicationId: string }
  | { kind: 'sendMessage'; message: ChatMessage }
  | { kind: 'markDone'; booking: Booking }
);

export interface OfflineQueueStorage {
  list(scope: string): string[];
  write(scope: string, key: string, value: string): void;
  remove(scope: string, key: string): void;
  clear(scope: string): void;
  /** Serialize drain passes across tabs when the platform supplies a shared lock. */
  withLock?(scope: string, work: () => Promise<void>): Promise<void>;
}

export type OfflineQueueSnapshot = { waiting: Waiting[]; refused: Refused[]; sent: Sent[] };
export const emptyOfflineQueue: OfflineQueueSnapshot = { waiting: [], refused: [], sent: [] };
const maxWrites = 50;

function isReference(value: Partial<WriteReference>) {
  return typeof value.key === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(value.key)
    && typeof value.target === 'string' && !!value.target && value.target.length <= 128;
}

function isWrite(value: Partial<OfflineWrite>) {
  if (!isReference(value)) return false;
  switch (value.kind) {
    case 'apply': return typeof value.note === 'string' && value.note.length <= MAX_APPLICATION_NOTE_LENGTH;
    case 'sendMessage': return typeof value.body === 'string' && !!value.body.trim() && [...value.body].length <= CHAT_MESSAGE_MAX_CHARS;
    case 'markDone': return true;
    default: return false;
  }
}

export function queueableOfflineAction(action: string) {
  return action === 'apply' || action === 'sendMessage' || action === 'markDone';
}

function decode(value: string): Waiting | Refused | undefined {
  try {
    const item = JSON.parse(value) as Waiting | Refused;
    if (item?.state === 'waiting' && Number.isFinite(item.addedAt) && isWrite(item)) return item;
    if (item?.state === 'refused' && queueableOfflineAction(item.kind) && isReference(item)
      && typeof item.code === 'string') return item;
  } catch {
    // A damaged record should not prevent other writes from loading.
  }
}

type Rejection = { status: number; code: string; reason?: string };
type Options = {
  storage: OfflineQueueStorage;
  scope: string;
  offline(): boolean;
  send(action: OfflineWrite): Promise<Sent>;
  failure(error: unknown): Rejection;
  unavailable(): Error;
};

export function createOfflineQueue({ storage, scope, offline, send, failure, unavailable }: Options) {
  const listeners = new Set<() => void>();
  let snapshot = emptyOfflineQueue;
  let persisted = '';
  let running: Promise<void> | undefined;
  let closed = false;

  function publish(next: OfflineQueueSnapshot) {
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function refresh() {
    if (closed) return;
    try {
      const raw = storage.list(scope);
      const current = JSON.stringify(raw);
      if (persisted === current) return;
      const entries = raw.flatMap((value) => {
        const entry = decode(value);
        return entry ? [entry] : [];
      });
      persisted = current;
      publish({
        waiting: entries.filter((entry): entry is Waiting => entry.state === 'waiting')
          .sort((a, b) => a.addedAt - b.addedAt),
        refused: entries.filter((entry): entry is Refused => entry.state === 'refused'),
        sent: snapshot.sent,
      });
    } catch {
      // Storage can be denied by the browser or temporarily unavailable.
    }
  }

  function findWaiting(action: OfflineWrite) {
    return snapshot.waiting.find((entry) => entry.key === action.key
      || (action.kind !== 'sendMessage' && entry.kind === action.kind && entry.target === action.target));
  }

  function enqueue(action: OfflineWrite) {
    refresh();
    if (findWaiting(action)) return;
    if (closed || snapshot.waiting.length + snapshot.refused.length >= maxWrites) throw unavailable();
    const addedAt = Math.max(Date.now(), (snapshot.waiting.at(-1)?.addedAt ?? 0) + 1);
    try {
      storage.write(scope, action.key, JSON.stringify({ ...action, state: 'waiting', addedAt }));
    } catch {
      throw unavailable();
    }
    refresh();
    // Report success only when a durable record can be read back.
    if (!findWaiting(action)) throw unavailable();
  }

  async function replay(continueReplay: () => boolean) {
    refresh();
    for (const action of snapshot.waiting) {
      if (closed || !continueReplay() || offline()) break;
      let result: Sent;
      try {
        result = await send(action);
      } catch (error) {
        if (closed || !continueReplay()) return;
        const { status, code, reason } = failure(error);
        if (!status || status >= 500 || [408, 425, 429].includes(status)) break;
        const { key, kind, target } = action;
        const refusal: Refused = { key, kind, target, state: 'refused', code, ...(reason && { reason }) };
        storage.write(scope, key, JSON.stringify(refusal));
        refresh();
        continue;
      }
      if (closed || !continueReplay()) return;
      storage.remove(scope, action.key);
      refresh();
      publish({ ...snapshot, sent: [...snapshot.sent.slice(-(maxWrites - 1)), result] });
    }
  }

  refresh();

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh,
    async submit<T>(action: OfflineWrite, online: () => Promise<T>): Promise<T | undefined> {
      if (closed || !isWrite(action)) throw unavailable();
      refresh();
      if (findWaiting(action)) return;
      // A new message joins the queue while older ones for its thread wait, so the server keeps composition order.
      const behindQueuedMessages = action.kind === 'sendMessage'
        && snapshot.waiting.some((entry) => entry.kind === 'sendMessage' && entry.target === action.target);
      if (!offline() && !behindQueuedMessages) {
        try {
          return await online();
        } catch (error) {
          if (failure(error).code !== 'network_error') throw error;
        }
      }
      enqueue(action);
    },
    drain(continueReplay = () => true) {
      if (closed || !continueReplay() || offline()) return Promise.resolve();
      if (!running) {
        const pass = () => replay(continueReplay);
        const run = () => storage.withLock ? storage.withLock(scope, pass) : pass();
        running = Promise.resolve().then(run).catch(() => {}).finally(() => { running = undefined; });
      }
      return running;
    },
    dismiss(key: string) {
      refresh();
      if (closed || !snapshot.refused.some((entry) => entry.key === key)) return;
      try {
        storage.remove(scope, key);
        refresh();
      } catch {
        // Keep showing the refusal until the device can remove it.
      }
    },
    clear() {
      closed = true;
      try { storage.clear(scope); } catch { /* A different sign-in uses another scope. */ }
      publish(emptyOfflineQueue);
    },
  };
}

export type OfflineQueue = ReturnType<typeof createOfflineQueue>;
