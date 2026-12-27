import { accountStep, hasTabs, isAppPath } from '@jeeker/shared';
import { usePathname, useRouter, type Href } from 'expo-router';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { useEffect, useRef, useState } from 'react';

import { useMe } from './me';
import { openPage } from './openPage';
import { useSession } from './session';

type Response = { notification: { request: { content: { data?: Record<string, unknown> } } } };

/**
 * Opens the screen a tapped push names, including the tap that started the app. The path is data
 * from the server: only an in-app route (starts with one slash) is followed. The tap that launched the
 * app waits until `/` has opened the first screen, so that its page opens on top of the tabs. A tap while
 * signed out, suspended or still signing up is dropped.
 */
export function usePushNavigation() {
  const router = useRouter();
  const pathname = usePathname();
  const { token } = useSession();
  const { me } = useMe();
  const [waiting, setWaiting] = useState<Href>();
  const blocked = token === null || (!!me && !!accountStep(me));
  const open = useRef<(path: unknown, launched?: boolean) => void>(() => undefined);
  open.current = (path, launched) => {
    if (!isAppPath(path)) return;
    // On `/` the first screen is still to come, and it would replace a page opened now.
    if (launched || token === undefined || pathname === '/') setWaiting(path as Href);
    else if (!blocked) openPage(router, path as Href);
  };

  useEffect(() => {
    if (waiting === undefined) return;
    if (blocked) setWaiting(undefined);
    else if (me && hasTabs(pathname)) {
      setWaiting(undefined);
      openPage(router, waiting);
    }
  }, [waiting, blocked, me, pathname, router]);

  useEffect(() => {
    if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return;
    let disposed = false;
    let remove: (() => void) | undefined;
    const pathOf = (response: Response | null | undefined) => response?.notification.request.content.data?.path;
    void import('expo-notifications').then(async (notifications) => {
      if (disposed) return;
      const subscription = notifications.addNotificationResponseReceivedListener((response) => open.current(pathOf(response)));
      remove = () => subscription.remove();
      // Cold start: the tap that launched the app arrives before any listener exists.
      const last = await notifications.getLastNotificationResponseAsync();
      if (!disposed && last) open.current(pathOf(last), true);
    }).catch(() => undefined);
    return () => {
      disposed = true;
      remove?.();
    };
  }, []);
}
