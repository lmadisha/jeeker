'use client';

import { PIN_RESEND_WAIT_SECONDS } from '@jeeker/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { clearToken, readToken, writeToken } from './token-storage';

interface Session {
  /** undefined until the stored token has been read, null when signed out. */
  token: string | null | undefined;
  /** The number being signed in, kept in memory only (never in the URL). */
  phone: string;
  resendWait: number;
  startPin(phone: string, resendWait?: number): void;
  signIn(token: string): void;
  signOut(): void;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [flow, setFlow] = useState({ phone: '', resendWait: PIN_RESEND_WAIT_SECONDS });

  useEffect(() => setToken(readToken()), []);

  const signIn = useCallback((next: string) => {
    writeToken(next);
    setToken(next);
  }, []);
  const signOut = useCallback(() => {
    clearToken();
    setToken(null);
  }, []);
  const startPin = useCallback(
    (phone: string, resendWait = PIN_RESEND_WAIT_SECONDS) => setFlow({ phone, resendWait }),
    [],
  );

  const value = useMemo(
    () => ({ token, ...flow, startPin, signIn, signOut }),
    [token, flow, startPin, signIn, signOut],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const session = useContext(Ctx);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}
