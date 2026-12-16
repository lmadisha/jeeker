import { apiUnreachable, createApiOfflineQueue, decodeOfflineSession, getMe, newIdempotencyKey, setOfflineSession, subscribeToApiReachability, type OfflineQueue, type OfflineQueueStorage, type OfflineSession, type OfflineStorage } from '@jeeker/api-client';
import { PIN_RESEND_WAIT_SECONDS } from '@jeeker/shared';
import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { apiBaseUrl } from './config';
import { usePushDevices } from './pushDevices';

const TOKEN_KEY = 'session_token';
const cacheFile = () => new File(Paths.cache, 'jeeker-offline-reads-v1.json');
const offlineStorage: OfflineStorage = {
  read: () => {
    const file = cacheFile();
    return file.exists ? file.textSync() : null;
  },
  write: (value) => {
    const file = cacheFile();
    if (!file.exists) file.create();
    file.writeSync(value);
  },
  clear: () => {
    const file = cacheFile();
    if (file.exists) file.delete();
  },
};

function queueDirectory(scope: string) {
  if (!/^[a-zA-Z0-9-]{1,128}$/.test(scope)) throw new Error('Invalid offline queue scope.');
  return new Directory(Paths.document, 'jeeker-offline-writes-v1', scope);
}
const offlineQueueStorage: OfflineQueueStorage = {
  list(scope) {
    const directory = queueDirectory(scope);
    if (!directory.exists) return [];
    return directory.list().flatMap((file) => file instanceof File && file.name.endsWith('.json') ? [file.textSync()] : []);
  },
  write(scope, key, value) {
    const directory = queueDirectory(scope);
    directory.create({ intermediates: true, idempotent: true });
    const file = new File(directory, `${key}.json`);
    if (!file.exists) file.create();
    file.writeSync(value);
  },
  remove(scope, key) {
    const file = new File(queueDirectory(scope), `${key}.json`);
    if (file.exists) file.delete();
  },
  clear(scope) {
    const directory = queueDirectory(scope);
    if (directory.exists) directory.delete();
  },
};

interface Session {
  /** undefined while the stored token is being read, null when signed out. */
  token: string | null | undefined;
  offlineQueue?: OfflineQueue;
  /** The number being signed in, kept in memory only. */
  phone: string;
  /** Seconds to wait before a resend, as of when `phone` was set. */
  resendWait: number;
  startPin(phone: string, resendWait?: number): void;
  signIn(token: string): Promise<void>;
  signOut(): Promise<void>;
  pushPending: boolean;
  sessionKey?: string;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<OfflineSession | null>();
  const previousSession = useRef<OfflineSession | null>(null);
  const queue = useMemo(() => session?.scope
    ? createApiOfflineQueue({ baseUrl: apiBaseUrl, getToken: () => session.token }, session.scope, offlineQueueStorage)
    : undefined, [session]);
  const token = session === undefined ? undefined : session?.token ?? null;
  const [signedInNow, setSignedInNow] = useState(false);
  const { pushPending, removePushDevices } = usePushDevices(token, signedInNow);
  const [flow, setFlow] = useState({ phone: '', resendWait: PIN_RESEND_WAIT_SECONDS });

  const updateSession = useCallback((next: OfflineSession | null) => {
    previousSession.current = next;
    setOfflineSession(next, offlineStorage);
    setSession(next);
  }, []);

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(TOKEN_KEY).then(async (value) => {
      const session = decodeOfflineSession(value);
      if (session && !session.scope) {
        const upgraded = { ...session, scope: newIdempotencyKey() };
        await SecureStore.setItemAsync(TOKEN_KEY, JSON.stringify(upgraded)).then(
          () => { session.scope = upgraded.scope; },
          () => {},
        );
      }
      if (!active) return;
      updateSession(session);
    }, () => {
      if (active) updateSession(null);
    });
    return () => { active = false; };
  }, [updateSession]);

  useEffect(() => {
    let active = true;
    let checking = false;
    const foreground = () => active && previousSession.current === session && AppState.currentState === 'active';
    const reconnect = (probe = false) => {
      if (!foreground()) return;
      if (!apiUnreachable()) void queue?.drain(foreground);
      if (probe && !checking) {
        checking = true;
        void getMe({ baseUrl: apiBaseUrl, getToken: () => token ?? null, liveOnly: true })
          .catch(() => {}).finally(() => { checking = false; });
      }
    };
    const wake = () => reconnect(true);
    const unsubscribe = subscribeToApiReachability(() => reconnect());
    const onState = AppState.addEventListener('change', (state) => {
      if (state === 'active') wake();
    });
    // Android can open Quick Settings without leaving the active app state.
    const onFocus = AppState.addEventListener('focus', wake);
    const retry = setInterval(() => {
      if (apiUnreachable()) wake();
      else if (queue?.getSnapshot().waiting.length) reconnect();
    }, 5000);
    reconnect();
    return () => {
      active = false;
      unsubscribe();
      onState.remove();
      onFocus.remove();
      clearInterval(retry);
    };
  }, [queue, session, token]);

  const signIn = useCallback(async (next: string) => {
    const session = { token: next, scope: newIdempotencyKey() };
    await SecureStore.setItemAsync(TOKEN_KEY, JSON.stringify(session));
    queue?.clear();
    updateSession(session);
    setSignedInNow(true);
  }, [queue, updateSession]);
  const signOut = useCallback(async () => {
    if (!(await removePushDevices())) return;
    queue?.clear();
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
    updateSession(null);
    setSignedInNow(false);
  }, [queue, removePushDevices, updateSession]);
  const startPin = useCallback(
    (phone: string, resendWait = PIN_RESEND_WAIT_SECONDS) => setFlow({ phone, resendWait }),
    [],
  );

  const value = useMemo(
    () => ({ token, sessionKey: session?.scope, offlineQueue: queue, ...flow, startPin, signIn, signOut, pushPending }),
    [token, session?.scope, queue, flow, startPin, signIn, signOut, pushPending],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const session = useContext(Ctx);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}
