import { PIN_RESEND_WAIT_SECONDS } from '@jeeker/shared';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { usePushDevices } from './pushDevices';

const TOKEN_KEY = 'session_token';

interface Session {
  /** undefined while the stored token is being read, null when signed out. */
  token: string | null | undefined;
  /** The number being signed in, kept in memory only. */
  phone: string;
  /** Seconds to wait before a resend, as of when `phone` was set. */
  resendWait: number;
  startPin(phone: string, resendWait?: number): void;
  signIn(token: string): Promise<void>;
  signOut(): Promise<void>;
  pushPending: boolean;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [signedInNow, setSignedInNow] = useState(false);
  const { pushPending, removePushDevices } = usePushDevices(token, signedInNow);
  const [flow, setFlow] = useState({ phone: '', resendWait: PIN_RESEND_WAIT_SECONDS });

  useEffect(() => {
    SecureStore.getItemAsync(TOKEN_KEY).then(setToken, () => setToken(null));
  }, []);

  const signIn = useCallback(async (next: string) => {
    await SecureStore.setItemAsync(TOKEN_KEY, next);
    setSignedInNow(true);
    setToken(next);
  }, []);
  const signOut = useCallback(async () => {
    if (!(await removePushDevices())) return;
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
    setSignedInNow(false);
    setToken(null);
  }, [removePushDevices]);
  const startPin = useCallback(
    (phone: string, resendWait = PIN_RESEND_WAIT_SECONDS) => setFlow({ phone, resendWait }),
    [],
  );

  const value = useMemo(
    () => ({ token, ...flow, startPin, signIn, signOut, pushPending }),
    [token, flow, startPin, signIn, signOut, pushPending],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const session = useContext(Ctx);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}
