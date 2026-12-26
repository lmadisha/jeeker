'use client';

import { ApiError, getMe, listNotifications, watchChat } from '@jeeker/api-client';
import { accountStep, menuSide, NOTIFICATIONS_POLL_SECONDS, type MeResponse, type UserType } from '@jeeker/shared';
import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { readSide, writeSide } from './token-storage';
import { useChatVisible } from './useChatVisible';

interface Me {
  me?: MeResponse;
  side?: UserType;
  unread: number;
  setSide(side: UserType): void;
  /** Fetches the account. Joins a request that is already running. */
  reload(): Promise<MeResponse>;
  refreshUnread(): Promise<void>;
}

const Ctx = createContext<Me>({
  unread: 0,
  setSide: () => {},
  reload: () => new Promise(() => {}), // No provider, so no account ever arrives.
  refreshUnread: async () => {},
});

const ignore = () => {};

export function MeProvider({ children }: { children: ReactNode }) {
  const { token, signOut } = useSession();
  const pathname = usePathname();
  const visible = useChatVisible();
  const [me, setMe] = useState<MeResponse>();
  const [unread, setUnread] = useState(0);
  const [remembered, setRemembered] = useState(readSide);
  const side = token ? menuSide(pathname, me?.types, remembered) : undefined;
  const loaded = useRef(false);
  const running = useRef<Promise<MeResponse>>(undefined);
  // SessionProvider remounts on a new session, so an unmounted provider holds an old one.
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const setSide = useCallback((next: UserType) => {
    writeSide(next);
    setRemembered(next);
  }, []);

  useEffect(() => {
    if (me && side && side !== remembered) setSide(side);
  }, [me, side, remembered, setSide]);

  const reload = useCallback(() => {
    running.current ??= getMe({ baseUrl: apiBaseUrl, getToken: () => token ?? null }).then(
      (next) => {
        if (mounted.current) {
          loaded.current = true;
          setMe(next);
        }
        return next;
      },
      (e: unknown) => {
        if (mounted.current && e instanceof ApiError && e.status === 401) signOut();
        throw e;
      },
    ).finally(() => { running.current = undefined; });
    return running.current;
  }, [token, signOut]);

  const refreshUnread = useCallback(async () => {
    if (!token) return;
    try {
      const page = await listNotifications({ baseUrl: apiBaseUrl, getToken: () => token });
      if (mounted.current) setUnread(page.unread);
    } catch (e) {
      // The poll is how an open page learns of a suspension or an ended session.
      if (mounted.current && e instanceof ApiError && (e.status === 401 || e.code === 'account_suspended')) {
        reload().catch(ignore);
      }
    }
  }, [token, reload]);

  useEffect(() => {
    if (!token || !visible) return;
    return watchChat(async () => {
      if (!loaded.current) reload().catch(ignore);
      await refreshUnread();
    }, NOTIFICATIONS_POLL_SECONDS);
  }, [token, visible, reload, refreshUnread]);

  return <Ctx.Provider value={{ me, side, unread, setSide, reload, refreshUnread }}>{children}</Ctx.Provider>;
}

export function useMe(): Me {
  return useContext(Ctx);
}

/** Whether the account was complete when the form opened. Saving does not change the answer. */
export function useCompleteAccount(): boolean {
  const { token } = useSession();
  const { reload } = useMe();
  const [complete, setComplete] = useState(false);
  useEffect(() => {
    if (!token) return;
    let active = true;
    reload().then((me) => { if (active) setComplete(!accountStep(me)); }, ignore);
    return () => { active = false; };
  }, [token, reload]);
  return complete;
}
