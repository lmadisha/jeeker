import type { ChatMessage, ChatMessages, EarningsResponse, NotificationsPage } from '@jeeker/shared';

import { queueableOfflineAction } from './offline-queue';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 64;
const MAX_LENGTH = 256 * 1024;

export interface OfflineStorage {
  read(): string | null;
  write(value: string): void;
  clear(): void;
}

/** Scope is an opaque local sign-in ID, separate from the bearer credential. */
export interface OfflineSession {
  token: string;
  scope: string;
}

export function decodeOfflineSession(value: string | null): OfflineSession | null {
  if (!value?.startsWith('{')) return value ? { token: value, scope: '' } : null;
  try {
    const { token, scope } = JSON.parse(value);
    return typeof token === 'string' && typeof scope === 'string' ? { token, scope } : null;
  } catch {
    return null;
  }
}

type Entry = { savedAt: number; data?: unknown; request: number };
type ActiveCache = OfflineSession & {
  storage: OfflineStorage;
  entries: Map<string, Entry>;
  generation: number;
  requests: number;
};
let active: ActiveCache | undefined;

function isFresh(entry: Entry, now: number) {
  return entry.savedAt <= now && now - entry.savedAt < MAX_AGE_MS;
}

function persist(cache: ActiveCache) {
  if (!cache.scope) return; // A legacy session has only its token, so keep snapshots in memory.
  try {
    const now = Date.now();
    for (const [key, entry] of cache.entries) {
      if (!isFresh(entry, now)) cache.entries.delete(key);
    }
    while (cache.entries.size > MAX_ENTRIES) cache.entries.delete(cache.entries.keys().next().value!);
    while (cache.entries.size) {
      const entries = [...cache.entries].filter(([, entry]) => entry.data !== undefined);
      if (!entries.length) break;
      const value = JSON.stringify({ scope: cache.scope, entries });
      if (value.length <= MAX_LENGTH) {
        cache.storage.write(value);
        return;
      }
      cache.entries.delete(cache.entries.keys().next().value!);
    }
    cache.storage.clear();
  } catch {
    // The last loaded content remains available in memory when storage is unavailable.
  }
}

export function suspendOfflineSession() {
  active = undefined;
}

export function setOfflineSession(session: OfflineSession | null, storage: OfflineStorage) {
  suspendOfflineSession();
  if (!session) {
    try { storage.clear(); } catch { /* Device storage may be blocked. */ }
    return;
  }

  const entries = new Map<string, Entry>();
  if (session.scope) {
    try {
      const raw = storage.read();
      if (raw) {
        const saved = JSON.parse(raw) as { scope: string; entries: [string, Entry][] };
        if (saved.scope === session.scope) {
          const now = Date.now();
          for (const [key, entry] of saved.entries) {
            if (isFresh(entry, now)) entries.set(key, entry);
          }
        }
      }
    } catch {
      entries.clear();
    }
  }
  // Keep the relative order of the initial GET and its polls across restarts.
  const requests = Math.max(0, ...[...entries.values()].map((entry) => entry.request));
  active = { ...session, storage, entries, generation: 0, requests };
  if (session.scope) persist(active);
  else {
    try { storage.clear(); } catch { /* Memory is already cleared. */ }
  }
}

// Only these read contracts are eligible. Verification, payout accounts, receipts,
// cancellation quotes, categories and staff reads go to the API every time.
const readPaths = /^\/v1\/(?:me(?:\/(?:earnings|payments|offerings))?|jobs(?:\/(?!open$)[^/]+(?:\/applicants)?|\/open\/[^/]+)?|recommendations\/jobs|applications\/mine|bookings(?:\/[^/]+)?|workers\/[^/]+\/profile|threads(?:\/[^/]+\/messages)?|notifications|blocks\/[^/]+)$/;

export function offlineReadKey(path: string): string | undefined {
  const route = path.split('?')[0]!;
  if (!readPaths.test(route)) return;
  // Open-job distance uses GPS, but the device's coordinates never form part of a cache key.
  return route.startsWith('/v1/jobs/open/') ? route : path;
}

function deviceCopy(path: string, data: unknown): unknown {
  return JSON.parse(JSON.stringify(data, (key, value) => {
    switch (key) {
      case 'surname':
        return undefined;
      case 'photo_url':
      case 'contact':
      case 'dispute':
        return null;
      case 'proof_photos':
      case 'media':
        return [];
      case 'address':
        return path.startsWith('/v1/bookings/') ? null : value;
      default:
        return value;
    }
  }));
}

export function offlineSnapshot<T>(baseUrl: string, token: string | undefined, path: string) {
  const cache = active;
  if (!cache || cache.token !== token) return;
  const key = JSON.stringify([baseUrl, path]);
  const generation = cache.generation;
  const request = ++cache.requests;
  const stillActive = () => active === cache && generation === cache.generation;
  const latest = () => stillActive() && request >= (cache.entries.get(key)?.request ?? 0);

  const remember = (entry: Entry) => {
    cache.entries.delete(key);
    cache.entries.set(key, entry);
    while (cache.entries.size > MAX_ENTRIES) cache.entries.delete(cache.entries.keys().next().value!);
    persist(cache);
  };

  return {
    read(): T | undefined {
      if (!stillActive()) return;
      const entry = cache.entries.get(key);
      if (!entry) return;
      if (isFresh(entry, Date.now())) return entry.data as T | undefined;
      cache.entries.delete(key);
      persist(cache);
    },
    write(data: T) {
      if (!latest() || data == null) return;
      const entry = { savedAt: Date.now(), data: deviceCopy(path, data), request };
      if (JSON.stringify(entry).length <= MAX_LENGTH) remember(entry);
      else remember({ savedAt: entry.savedAt, request });
    },
    update(merge: (saved: T | undefined) => T) {
      if (!stillActive()) return;
      const current = offlineSnapshot<T>(baseUrl, token, path);
      current?.write(merge(current.read()));
    },
    revision() {
      return stillActive() ? cache.entries.get(key)?.request ?? 0 : 0;
    },
    forget(all = false) {
      if (!stillActive()) return;
      if (all) {
        cache.generation++;
        cache.entries.clear();
        persist(cache);
      } else if (latest()) {
        remember({ savedAt: Date.now(), request });
      }
    },
  };
}

export function chatReceipts(baseUrl: string, token: string | undefined, path: string) {
  return offlineSnapshot<ChatMessage[]>(baseUrl, token, `${path}#sent`);
}

// Client-only metadata. Null means the cached GET chain contains no messages.
export const cachedChatCursor = Symbol('cachedChatCursor');
export type ChatPage = ChatMessages & { [cachedChatCursor]?: string | null };

/** A reopened paginated list can follow only the cursors that were loaded before. */
export function offlineRead<T>(baseUrl: string, token: string | undefined, key: string, saved: T | undefined): T | undefined {
  if (saved === undefined) return;
  // Saved before #266, when "paid" also meant money that was not sent yet.
  if (key === '/v1/me/earnings' && (saved as Partial<EarningsResponse>).on_its_way_cents === undefined) return;
  if (key === '/v1/notifications') {
    const first = saved as NotificationsPage;
    const items = new Map(first.notifications.map((item) => [item.id, item]));
    const visited = new Set<string>();
    let cursor = first.next_cursor;
    while (cursor && !visited.has(cursor)) {
      visited.add(cursor);
      const page = offlineSnapshot<NotificationsPage>(baseUrl, token, `${key}?before=${encodeURIComponent(cursor)}`)?.read();
      if (!page) break;
      for (const item of page.notifications) {
        if (!items.has(item.id)) items.set(item.id, item);
      }
      cursor = page.next_cursor;
    }
    return { ...first, notifications: [...items.values()], next_cursor: null } as T;
  }
  if (/^\/v1\/threads\/[^/]+\/messages$/.test(key)) {
    const first = saved as ChatMessages;
    const items = new Map(first.messages.map((item) => [item.id, item]));
    let metadata = first;
    let revision = offlineSnapshot(baseUrl, token, key)?.revision() ?? 0;
    let after = first.messages.at(-1)?.id;
    while (after) {
      const poll = offlineSnapshot<ChatMessages>(baseUrl, token, `${key}?after=${encodeURIComponent(after)}`);
      if (!poll) break;
      const page = poll.read();
      if (!page) break;
      const pollRevision = poll.revision();
      if (pollRevision >= revision) {
        metadata = page;
        revision = pollRevision;
      }
      const last = page.messages.at(-1)?.id;
      if (!last || items.has(last)) break;
      for (const item of page.messages) items.set(item.id, item);
      after = last;
    }
    const receipts = chatReceipts(baseUrl, token, key)?.read() ?? [];
    const fetchedCount = items.size;
    for (const message of receipts) {
      if (!items.has(message.id)) items.set(message.id, message);
    }
    const messages = [...items.values()];
    if (receipts.length) {
      messages.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    }
    return {
      ...metadata, messages,
      ...(items.size > fetchedCount && { [cachedChatCursor]: after ?? null }),
    } as T;
  }
  return saved;
}

export type OfflineAction = 'apply' | 'sendMessage' | 'markDone' | 'write';

export function blocksOfflineAction(offline: boolean, action: OfflineAction | undefined) {
  return offline && action !== undefined && !queueableOfflineAction(action);
}
