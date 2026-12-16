'use client';

import { apiUnreachable, createApiOfflineQueue, getMe, setOfflineSession, subscribeToApiReachability, type OfflineQueue, type OfflineSession } from '@jeeker/api-client';
import { PIN_RESEND_WAIT_SECONDS } from '@jeeker/shared';
import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { apiBaseUrl } from './config';
import { clearToken, offlineQueueStorage, offlineStorage, OFFLINE_WRITES_PREFIX, readStoredSession, SESSION_TOKEN_KEY, writeToken } from './token-storage';

interface Session {
  /** undefined until the stored token has been read, null when signed out. */
  token: string | null | undefined;
  offlineQueue?: OfflineQueue;
  /** The number being signed in, kept in memory only (never in the URL). */
  phone: string;
  resendWait: number;
  startPin(phone: string, resendWait?: number): void;
  signIn(token: string): void;
  signOut(): void;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<OfflineSession | null>();
  const previousSession = useRef<OfflineSession | null>(null);
  const queue = useMemo(() => session?.scope
    ? createApiOfflineQueue({ baseUrl: apiBaseUrl, getToken: () => session.token }, session.scope, offlineQueueStorage)
    : undefined, [session]);
  const token = session === undefined ? undefined : session?.token ?? null;
  const [flow, setFlow] = useState({ phone: '', resendWait: PIN_RESEND_WAIT_SECONDS });

  const updateSession = useCallback((next: OfflineSession | null) => {
    const previous = previousSession.current;
    if (previous?.scope && previous.scope !== next?.scope) {
      try { offlineQueueStorage.clear(previous.scope); } catch { /* Storage is unavailable. */ }
    }
    previousSession.current = next;
    setOfflineSession(next, offlineStorage);
    setSession(next);
  }, []);

  useEffect(() => {
    const loadSession = () => {
      const stored = readStoredSession();
      const session = stored && !stored.scope ? writeToken(stored.token) : stored;
      updateSession(session);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === SESSION_TOKEN_KEY || event.key === null) loadSession();
    };
    loadSession();
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [updateSession]);

  useEffect(() => {
    let active = true;
    let checking = false;
    const current = () => active && previousSession.current === session;
    const visible = () => current() && !document.hidden && navigator.onLine;
    const reconnect = (probe = false) => {
      if (!visible()) return;
      if (!apiUnreachable()) {
        void queue?.drain(visible);
      } else if (probe && !checking) {
        checking = true;
        void getMe({ baseUrl: apiBaseUrl, getToken: () => token ?? null, liveOnly: true })
          .catch(() => {}).finally(() => { checking = false; });
      }
    };
    const wake = () => reconnect(true);
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(OFFLINE_WRITES_PREFIX)) {
        queue?.refresh();
        reconnect();
      }
    };
    const unsubscribe = subscribeToApiReachability(() => reconnect());
    const retry = window.setInterval(() => {
      if (queue?.getSnapshot().waiting.length || apiUnreachable()) wake();
    }, 5000);
    window.addEventListener('online', wake);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', wake);
    reconnect();
    return () => {
      active = false;
      unsubscribe();
      window.clearInterval(retry);
      window.removeEventListener('online', wake);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [queue, session, token]);

  const signIn = useCallback((next: string) => {
    const nextSession = writeToken(next);
    queue?.clear();
    updateSession(nextSession);
  }, [queue, updateSession]);
  const signOut = useCallback(() => {
    queue?.clear();
    clearToken();
    updateSession(null);
  }, [queue, updateSession]);
  const startPin = useCallback(
    (phone: string, resendWait = PIN_RESEND_WAIT_SECONDS) => setFlow({ phone, resendWait }),
    [],
  );

  const value = useMemo(
    () => ({ token, offlineQueue: queue, ...flow, startPin, signIn, signOut }),
    [token, queue, flow, startPin, signIn, signOut],
  );
  return <Ctx.Provider value={value}><Fragment key={session?.scope}>{children}</Fragment></Ctx.Provider>;
}

export function useSession(): Session {
  const session = useContext(Ctx);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}

export function useOptionalOfflineQueue() {
  return useContext(Ctx)?.offlineQueue;
}
