'use client';

import { apiUnreachable, createAccountDeletion, createApiOfflineQueue, decodeOfflineSession, getMe, isAccountDeletionSession, setOfflineSession, subscribeToApiReachability, suspendOfflineSession, type AccountDeletionState, type OfflineQueue, type OfflineSession, type SocialProof } from '@jeeker/api-client';
import { type PhoneChannel, PIN_RESEND_WAIT_SECONDS } from '@jeeker/shared';
import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { apiBaseUrl } from './config';
import { clearSide, clearToken, offlineQueueStorage, offlineStorage, OFFLINE_WRITES_PREFIX, readSessionSlot, SESSION_TOKEN_KEY, writeDeletionSession, writeToken } from './token-storage';

interface Session {
  /** undefined until the stored token has been read, null when signed out. */
  token: string | null | undefined;
  offlineQueue?: OfflineQueue;
  /** The number being signed in, kept in memory only (never in the URL). */
  phone: string;
  resendWait: number;
  pinMethod: 'phone' | 'email';
  phoneChannel: PhoneChannel;
  startPin(phone: string, resendWait?: number, pinMethod?: 'phone' | 'email', phoneChannel?: PhoneChannel): void;
  signIn(token: string): void;
  signOut(): void;
  /** Google's answer while the account that it belongs to is not known yet. Kept in memory only. */
  socialTicket?: SocialProof;
  setSocialTicket(ticket?: SocialProof): void;
  deletionState: AccountDeletionState | null;
  confirmDeletion(): void;
  retryDeletion(): Promise<void>;
  dismissDeletion(): Promise<boolean>;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<OfflineSession | null>();
  const previousSession = useRef<OfflineSession | null>(null);
  const activeQueue = useRef<OfflineQueue | undefined>(undefined);
  const queue = useMemo(() => session?.scope
    ? createApiOfflineQueue({ baseUrl: apiBaseUrl, getToken: () => session.token }, session.scope, offlineQueueStorage)
    : undefined, [session]);
  const token = session === undefined ? undefined : session?.token ?? null;
  const [flow, setFlow] = useState<{ phone: string; resendWait: number; pinMethod: 'phone' | 'email'; phoneChannel: PhoneChannel }>({ phone: '', pinMethod: 'phone', phoneChannel: 'sms', resendWait: PIN_RESEND_WAIT_SECONDS });

  const [socialTicket, setSocialTicket] = useState<SocialProof>();

  useEffect(() => { activeQueue.current = queue; }, [queue]);

  const clearQueue = useCallback((scope: string) => {
    clearSide();
    if (previousSession.current?.scope === scope && activeQueue.current) {
      activeQueue.current.clear();
    } else {
      try { offlineQueueStorage.clear(scope); } catch { /* Storage is unavailable. */ }
    }
  }, []);

  const updateSession = useCallback((next: OfflineSession | null) => {
    const previous = previousSession.current;
    if (previous?.scope && previous.scope !== next?.scope) {
      clearQueue(previous.scope);
    }
    previousSession.current = next;
    setOfflineSession(next, offlineStorage);
    setSession(next);
    // Every sign-in and sign-out, so that the next person on this computer gets no one else's ticket.
    setSocialTicket(undefined);
  }, [clearQueue]);

  const [deletion] = useState(() => createAccountDeletion({ baseUrl: apiBaseUrl }, {
    save: writeDeletionSession,
    forget: (previous, scope) => {
      if (scope) clearQueue(scope);
      if (!clearToken(previous) && readSessionSlot() !== null) return;
      updateSession(null);
      setFlow({ phone: '', pinMethod: 'phone', phoneChannel: 'sms', resendWait: PIN_RESEND_WAIT_SECONDS });
    },
  }));
  const deletionState = useSyncExternalStore(deletion.subscribe, deletion.snapshot, () => null);

  useEffect(() => {
    const loadSession = () => {
      const raw = readSessionSlot();
      const stored = decodeOfflineSession(deletion.restore(raw));
      if (isAccountDeletionSession(raw)) {
        suspendOfflineSession();
        if (!previousSession.current) setSession(null);
        return;
      }
      const session = stored && !stored.scope ? writeToken(stored.token) : stored;
      updateSession(session);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === SESSION_TOKEN_KEY || event.key === null) loadSession();
    };
    loadSession();
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [deletion, updateSession]);

  useEffect(() => {
    let active = true;
    let checking = false;
    const current = () => active && previousSession.current === session && !deletion.snapshot();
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
  }, [deletion, queue, session, token]);

  const signIn = useCallback((next: string) => {
    if (deletion.snapshot()) return;
    const nextSession = writeToken(next);
    updateSession(nextSession);
  }, [deletion, updateSession]);
  const signOut = useCallback(() => {
    if (deletion.snapshot()) return;
    if (token) clearToken(token);
    updateSession(null);
  }, [deletion, token, updateSession]);
  const confirmDeletion = useCallback(() => {
    if (!session || deletion.snapshot()) return;
    suspendOfflineSession();
    void deletion.confirm(session.token, session.scope);
  }, [deletion, session]);
  const dismissDeletion = useCallback(() => deletion.dismiss(
    (restored) => updateSession(decodeOfflineSession(restored)),
  ), [deletion, updateSession]);
  const startPin = useCallback(
    (phone: string, resendWait = PIN_RESEND_WAIT_SECONDS, pinMethod: 'phone' | 'email' = 'phone', phoneChannel: PhoneChannel = 'sms') =>
      setFlow({ phone, resendWait, pinMethod, phoneChannel }),
    [],
  );

  const value = useMemo(
    () => ({
      token: deletionState ? null : token, offlineQueue: deletionState ? undefined : queue, ...flow, startPin, signIn, signOut,
      deletionState, confirmDeletion, retryDeletion: deletion.retry, dismissDeletion, socialTicket, setSocialTicket,
    }),
    [token, queue, flow, startPin, signIn, signOut, deletion, deletionState, confirmDeletion, dismissDeletion, socialTicket],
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
