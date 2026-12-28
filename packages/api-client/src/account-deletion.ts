const MARKER = 'jeeker-account-deletion:';

export type AccountDeletionState =
  | 'running' | 'resume' | 'pending' | 'blocked' | 'unavailable' | 'offline'
  | 'unknown' | 'storage' | 'denied' | 'invalid' | 'expired' | 'complete';

export interface AccountDeletionStorage {
  save(value: string, previous: string): void | Promise<void>;
  forget(previous: string, scope?: string): void | Promise<void>;
}

type Intent = { token: string; key: string; scope?: string };
const storedStates = ['pending', 'blocked', 'unavailable', 'denied', 'invalid'] as const;
type StoredState = (typeof storedStates)[number];

const errorStates: Record<string, AccountDeletionState> = {
  network_error: 'offline',
  account_deletion_bookings_open: 'blocked',
  account_deletion_unavailable: 'unavailable',
  account_deletion_cleanup_pending: 'pending',
  permission_denied: 'denied',
  validation_failed: 'invalid',
  unauthenticated: 'expired',
  rate_limited: 'unavailable',
};

export function isAccountDeletionSession(value: string | null) {
  return value?.startsWith(MARKER) ?? false;
}

function ordinarySession({ token, scope }: Intent) {
  return scope ? JSON.stringify({ token, scope }) : token;
}

export function accountDeletion({
  save, forget, send, newKey, errorCode,
}: AccountDeletionStorage & {
  send(intent: Intent): Promise<void>;
  newKey(): string;
  errorCode(error: unknown): string;
}) {
  const listeners = new Set<() => void>();
  let state: AccountDeletionState | null = null;
  let intent: Intent | undefined;
  let storedValue: string | undefined;
  let storedState: StoredState | undefined;
  let cleanupPending = false;

  function publish(next: typeof state) {
    state = next;
    for (const listener of listeners) listener();
  }

  function restore(value: string | null): string | null {
    if (!value || !isAccountDeletionSession(value)) {
      if (intent || (value && state)) {
        intent = undefined;
        storedValue = undefined;
        publish(value ? null : 'expired');
      }
      return value;
    }
    try {
      const restored = JSON.parse(value.slice(MARKER.length)) as (Partial<Intent> & { state?: StoredState }) | null;
      if (typeof restored?.token !== 'string' || typeof restored.key !== 'string') return null;
      const stateOnDisk = restored.state && storedStates.includes(restored.state) ? restored.state : undefined;
      if (state === 'running' && restored.token === intent?.token && restored.key === intent.key) {
        storedValue = value;
        storedState = stateOnDisk;
        cleanupPending ||= storedState === 'pending';
        return null;
      }
      const scope = typeof restored.scope === 'string' ? restored.scope : undefined;
      intent = { token: restored.token, key: restored.key, scope };
      storedValue = value;
      storedState = stateOnDisk;
      cleanupPending = storedState === 'pending';
      publish(storedState ?? 'resume');
      return null;
    } catch {
      return null;
    }
  }

  async function retry() {
    if (!intent || state === 'running' || state === 'blocked' || state === 'denied' || state === 'invalid') return;
    const current = intent;
    const uncertain = state === 'resume' || state === 'offline' || state === 'unknown';
    publish('running');
    if (!storedValue || storedState === 'unavailable') {
      try {
        // Replace the regular session in a single write before contacting the server.
        const value = MARKER + JSON.stringify(current);
        await save(value, storedValue ?? ordinarySession(current));
        if (intent !== current) return;
        storedValue = value;
        storedState = undefined;
      } catch {
        if (intent === current) publish('storage');
        return;
      }
    }
    let result: AccountDeletionState = 'complete';
    try {
      await send(current);
    } catch (error) {
      const code = errorCode(error);
      result = Object.hasOwn(errorStates, code) ? errorStates[code]! : 'unknown';
    }
    if (intent !== current) return;
    // A later service outage does not establish the result of an earlier request.
    if (uncertain && result === 'unavailable') result = 'unknown';
    if (result === 'pending') cleanupPending = true;
    if (cleanupPending && result !== 'complete' && result !== 'expired') result = 'pending';
    const previous = storedValue;
    if (result === 'complete' || result === 'expired') {
      intent = undefined;
      await Promise.resolve().then(() => forget(previous, current.scope)).catch(() => {});
    } else {
      const next = storedStates.find((stored) => stored === result);
      if (next && next !== storedState) {
        // Reopening the app must preserve definitive refusals and known cleanup.
        const value = MARKER + JSON.stringify({ ...current, state: next });
        await Promise.resolve().then(() => save(value, previous)).then(
          () => { if (intent === current) { storedValue = value; storedState = next; } },
          () => {},
        );
      }
      if (intent !== current) return;
    }
    publish(result);
  }

  async function confirm(token: string, scope?: string) {
    if (state !== null) return;
    intent = { token, key: newKey(), scope };
    storedValue = undefined;
    storedState = undefined;
    cleanupPending = false;
    await retry();
  }

  /** Returns the ordinary session only when the server confirmed that erasure did not start. */
  async function dismiss(restoreSession: (token: string | null) => void): Promise<boolean> {
    if (state === 'complete' || state === 'expired') {
      restoreSession(null);
      publish(null);
      return true;
    }
    if (!intent || (state !== 'blocked' && state !== 'unavailable' && state !== 'denied' && state !== 'invalid' && state !== 'storage')) return false;
    const current = intent;
    const session = ordinarySession(current);
    const before = state;
    publish('running');
    try {
      if (storedValue) await save(session, storedValue);
    } catch {
      if (intent === current) publish(before);
      return false;
    }
    if (intent !== current) return false;
    intent = undefined;
    restoreSession(session);
    publish(null);
    return true;
  }

  return {
    restore,
    confirm,
    retry,
    dismiss,
    snapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
