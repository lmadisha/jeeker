import { ApiError, getMe, listNotifications, watchChat } from '@jeeker/api-client';
import { accountStep, menuSide, needsAccount, NOTIFICATIONS_POLL_SECONDS, type MeResponse, type UserType } from '@jeeker/shared';
import { usePathname, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { apiBaseUrl } from './config';
import { SIDE_KEY, useSession } from './session';

interface Me {
  me?: MeResponse;
  side?: UserType;
  unread: number;
  setSide(side: UserType): void;
  /** Resolves to undefined when the session it was asked for has ended. */
  reload(): Promise<MeResponse | undefined>;
  refreshUnread(): void;
}

const Ctx = createContext<Me>({ unread: 0, setSide: () => {}, reload: () => Promise.resolve(undefined), refreshUnread: () => {} });
export const useMe = () => useContext(Ctx);

/** What `reload()` rejects with when the token is dead and signing out did not work. */
export const signOutFailed = new Error('Sign-out failed');

/** One per token. Everything loaded is tied to it, so nothing of one session shows in another. */
interface Slot {
  token: string | null | undefined;
  reading?: Promise<void>;
  loading?: Promise<MeResponse | undefined>;
  loaded?: boolean;
  counts: number;
}
interface State { slot: Slot; me?: MeResponse; remembered?: UserType; unread: number }

export function MeProvider({ children }: { children: ReactNode }) {
  const { token, signOut } = useSession();
  const pathname = usePathname();
  const slot = useMemo<Slot>(() => ({ token, counts: 0 }), [token]);
  const live = useRef(slot);
  live.current = slot;
  const signOutRef = useRef(signOut);
  signOutRef.current = signOut;
  const [state, setState] = useState<State>({ slot, unread: 0 });
  const { me, remembered, unread } = state.slot === slot ? state : { me: undefined, remembered: undefined, unread: 0 };

  const update = useCallback((patch: (old: State) => Partial<State>) => {
    if (live.current !== slot) return;
    setState((old) => {
      const own = old.slot === slot ? old : { slot, unread: 0 };
      return { ...own, ...patch(own) };
    });
  }, [slot]);

  const readSide = useCallback(() => slot.reading ??= SecureStore.getItemAsync(SIDE_KEY).then((value) => {
    if (value === 'client' || value === 'worker') update((old) => ({ remembered: old.remembered ?? value }));
  }, () => {}), [slot, update]);

  const reload = useCallback(() => {
    if (!slot.token) return Promise.resolve(undefined);
    return slot.loading ??= (async () => {
      try {
        const [account] = await Promise.all([getMe({ baseUrl: apiBaseUrl, getToken: () => slot.token ?? null }), readSide()]);
        if (live.current !== slot) return undefined;
        slot.loaded = true;
        update(() => ({ me: account }));
        return account;
      } catch (error) {
        if (live.current !== slot) return undefined;
        if (error instanceof ApiError && error.status === 401) {
          await signOutRef.current().catch(() => { throw signOutFailed; });
        }
        throw error;
      } finally {
        slot.loading = undefined;
      }
    })();
  }, [slot, readSide, update]);

  const count = useCallback(async () => {
    const request = ++slot.counts;
    const page = await listNotifications({ baseUrl: apiBaseUrl, getToken: () => slot.token ?? null });
    if (request === slot.counts) update(() => ({ unread: page.unread }));
  }, [slot, update]);
  const refreshUnread = useCallback(() => { if (slot.token) void count().catch(() => {}); }, [slot, count]);

  const setSide = useCallback((side: UserType) => {
    if (!slot.token || live.current !== slot) return;
    update(() => ({ remembered: side }));
    void SecureStore.setItemAsync(SIDE_KEY, side).catch(() => {});
  }, [slot, update]);

  const side = token ? menuSide(pathname, me?.types, remembered) : undefined;
  useEffect(() => {
    if (me && side && side !== remembered) setSide(side);
  }, [me, side, remembered, setSide]);

  useEffect(() => {
    if (!slot.token) return;
    void readSide();
    const tryReload = () => { void reload().catch(() => {}); };
    let stop: (() => void) | undefined;
    const start = () => {
      stop ??= watchChat(async () => {
        if (!slot.loaded) tryReload();
        try {
          await count();
        } catch (error) {
          // A suspension or an ended session: the account says which.
          if (live.current === slot && error instanceof ApiError
            && (error.status === 401 || error.code === 'account_suspended')) tryReload();
        }
      }, NOTIFICATIONS_POLL_SECONDS);
    };
    const halt = () => {
      stop?.();
      stop = undefined;
    };
    if (AppState.currentState === 'active') start();
    const listener = AppState.addEventListener('change', (next) => (next === 'active' ? start() : halt()));
    return () => {
      listener.remove();
      halt();
    };
  }, [slot, readSide, reload, count]);

  const value = useMemo(() => ({ me, side, unread, setSide, reload, refreshUnread }),
    [me, side, unread, setSide, reload, refreshUnread]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Whether the account was complete when the form opened. Saving does not change the answer. */
export function useCompleteAccount(): boolean {
  const { token } = useSession();
  const { reload } = useMe();
  const [complete, setComplete] = useState(false);
  useEffect(() => {
    if (!token) return;
    let active = true;
    reload().then((me) => { if (active) setComplete(!!me && !accountStep(me)); }, () => {});
    return () => { active = false; };
  }, [token, reload]);
  return complete;
}

/** Sends a page that needs an account to `/` when there is none, or it is suspended or unfinished. */
export function PageGuard() {
  const router = useRouter();
  const pathname = usePathname();
  const { token, deletionState } = useSession();
  const { me } = useMe();
  // While an account is being deleted, the deletion screen covers the page.
  const leave = !deletionState && needsAccount(pathname) && (token === null || (!!me && !!accountStep(me)));
  useEffect(() => {
    if (!leave) return;
    // Clear the stack first, so that nothing private stays behind `/`.
    if (router.canDismiss()) router.dismissAll();
    router.replace('/');
  }, [leave, router]);
  return null;
}
