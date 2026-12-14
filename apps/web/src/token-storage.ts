import { decodeOfflineSession, newIdempotencyKey, type OfflineQueueStorage, type OfflineStorage } from '@jeeker/api-client';

// The one place the web app keeps the session token.
// Open decision (docs/decisions.md): move to an httpOnly cookie once the API and web share a domain.
export const SESSION_TOKEN_KEY = 'jeeker.session_token';
const OFFLINE_KEY = 'jeeker.offline-reads.v1';
export const OFFLINE_WRITES_PREFIX = 'jeeker.offline-writes.v1.';
const writePrefix = (scope: string) => `${OFFLINE_WRITES_PREFIX}${scope}.`;

function writeKeys(scope: string) {
  const prefix = writePrefix(scope);
  return Object.keys(localStorage).filter((key) => key.startsWith(prefix));
}

export const offlineQueueStorage: OfflineQueueStorage = {
  list: (scope) => writeKeys(scope).flatMap((key) => {
    const value = localStorage.getItem(key);
    return value === null ? [] : [value];
  }),
  write: (scope, key, value) => localStorage.setItem(writePrefix(scope) + key, value),
  remove: (scope, key) => localStorage.removeItem(writePrefix(scope) + key),
  clear: (scope) => writeKeys(scope).forEach((key) => localStorage.removeItem(key)),
  async withLock(scope, work) {
    if (navigator.locks) await navigator.locks.request(writePrefix(scope), work);
    else await work();
  },
};

export const offlineStorage: OfflineStorage = {
  read: () => globalThis.sessionStorage?.getItem(OFFLINE_KEY) ?? null,
  write: (value) => globalThis.sessionStorage?.setItem(OFFLINE_KEY, value),
  clear: () => globalThis.sessionStorage?.removeItem(OFFLINE_KEY),
};

export function readStoredSession() {
  try {
    return decodeOfflineSession(globalThis.localStorage?.getItem(SESSION_TOKEN_KEY) ?? null);
  } catch {
    return null; // storage blocked (private mode, policy)
  }
}

export function readToken(): string | null {
  return readStoredSession()?.token ?? null;
}

export function writeToken(token: string) {
  const session = { token, scope: newIdempotencyKey() };
  try {
    globalThis.localStorage?.setItem(SESSION_TOKEN_KEY, JSON.stringify(session));
  } catch {
    // Signed in for this tab only; the next visit asks again.
  }
  return session;
}

export function clearToken(): void {
  try {
    globalThis.localStorage?.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // nothing stored
  }
}
