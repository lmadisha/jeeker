import { apiUnreachable, createAccountDeletion, createApiOfflineQueue, decodeOfflineSession, getMe, newIdempotencyKey, setOfflineSession, subscribeToApiReachability, suspendOfflineSession, type AccountDeletionState, type OfflineQueue, type OfflineQueueStorage, type OfflineSession, type OfflineStorage, type SocialProof } from '@jeeker/api-client';
import { type PhoneChannel, PIN_RESEND_WAIT_SECONDS } from '@jeeker/shared';
import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { apiBaseUrl } from './config';
import { usePushDevices } from './pushDevices';

const TOKEN_KEY = 'session_token';
/** Which side's menu shows. Forgotten with the session, because phones are shared. */
export const SIDE_KEY = 'menu_side';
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
  pinMethod: 'phone' | 'email';
  phoneChannel: PhoneChannel;
  startPin(phone: string, resendWait?: number, pinMethod?: 'phone' | 'email', phoneChannel?: PhoneChannel): void;
  signIn(token: string): Promise<void>;
  signOut(): Promise<void>;
  /** Google's answer while the account that it belongs to is not known yet. Kept in memory only. */
  socialTicket?: SocialProof;
  setSocialTicket(ticket?: SocialProof): void;
  pushPending: boolean;
  sessionKey?: string;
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
  const [signedInNow, setSignedInNow] = useState(false);
  const [flow, setFlow] = useState<{ phone: string; resendWait: number; pinMethod: 'phone' | 'email'; phoneChannel: PhoneChannel }>({ phone: '', pinMethod: 'phone', phoneChannel: 'sms', resendWait: PIN_RESEND_WAIT_SECONDS });
  const [socialTicket, setSocialTicket] = useState<SocialProof>();

  useEffect(() => { activeQueue.current = queue; }, [queue]);

  const clearQueue = useCallback((scope: string) => {
    void SecureStore.deleteItemAsync(SIDE_KEY).catch(() => {});
    if (previousSession.current?.scope === scope && activeQueue.current) {
      activeQueue.current.clear();
    } else {
      try { offlineQueueStorage.clear(scope); } catch { /* Storage is unavailable. */ }
    }
  }, []);

  const updateSession = useCallback((next: OfflineSession | null) => {
    const previous = previousSession.current;
    if (previous?.scope && previous.scope !== next?.scope) clearQueue(previous.scope);
    previousSession.current = next;
    setOfflineSession(next, offlineStorage);
    setSession(next);
    // Every sign-in and sign-out, so that the next person on this phone gets no one else's ticket.
    setSocialTicket(undefined);
  }, [clearQueue]);

  const [deletion] = useState(() => createAccountDeletion({ baseUrl: apiBaseUrl }, {
    save: (value) => SecureStore.setItemAsync(TOKEN_KEY, value),
    forget: async (_previous, scope) => {
      if (scope && scope !== previousSession.current?.scope) clearQueue(scope);
      updateSession(null);
      setSignedInNow(false);
      setFlow({ phone: '', pinMethod: 'phone', phoneChannel: 'sms', resendWait: PIN_RESEND_WAIT_SECONDS });
      await SecureStore.deleteItemAsync(TOKEN_KEY);
    },
  }));
  const deletionState = useSyncExternalStore(deletion.subscribe, deletion.snapshot);
  const activeToken = deletionState ? null : token;
  const { pushPending, removePushDevices } = usePushDevices(activeToken, signedInNow);

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(TOKEN_KEY).then(async (value) => {
      if (!active) return;
      const session = decodeOfflineSession(deletion.restore(value));
      if (deletion.snapshot()) {
        suspendOfflineSession();
        setSession(null);
        return;
      }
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
  }, [deletion, updateSession]);

  useEffect(() => {
    let active = true;
    let checking = false;
    const foreground = () => active && previousSession.current === session && !deletion.snapshot() && AppState.currentState === 'active';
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
  }, [deletion, queue, session, token]);

  const signIn = useCallback(async (next: string) => {
    if (deletion.snapshot()) return;
    const session = { token: next, scope: newIdempotencyKey() };
    await SecureStore.setItemAsync(TOKEN_KEY, JSON.stringify(session));
    updateSession(session);
    setSignedInNow(true);
  }, [deletion, updateSession]);
  const signOut = useCallback(async () => {
    if (deletion.snapshot() || !(await removePushDevices()) || deletion.snapshot()) return;
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
    updateSession(null);
    setSignedInNow(false);
  }, [deletion, removePushDevices, updateSession]);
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
      token: activeToken, sessionKey: session?.scope, offlineQueue: deletionState ? undefined : queue,
      ...flow, startPin, signIn, signOut, pushPending, socialTicket, setSocialTicket,
      deletionState, confirmDeletion, retryDeletion: deletion.retry, dismissDeletion,
    }),
    [activeToken, session?.scope, queue, flow, startPin, signIn, signOut, pushPending, socialTicket, deletion, deletionState, confirmDeletion, dismissDeletion],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const session = useContext(Ctx);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}
