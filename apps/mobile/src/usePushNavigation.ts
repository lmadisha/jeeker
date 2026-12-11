import { isAppPath } from '@jeeker/shared';
import { useRouter, type Href } from 'expo-router';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { useEffect, useRef } from 'react';

type Response = { notification: { request: { content: { data?: Record<string, unknown> } } } };

/**
 * Opens the screen a tapped push names, including the tap that started the app. The path is data
 * from the server: only an in-app route (starts with one slash) is followed. The tap that launched the
 * app waits until the stored session is read; a tap while signed out is dropped.
 */
export function usePushNavigation(signedIn: boolean) {
  const router = useRouter();
  const launch = useRef<unknown>(undefined);
  const signedInRef = useRef(signedIn);
  signedInRef.current = signedIn;
  const open = useRef<(path: unknown) => void>(() => undefined);
  open.current = (path) => {
    if (signedIn && isAppPath(path)) router.push(path as Href);
  };

  useEffect(() => {
    if (signedIn && launch.current !== undefined) {
      const path = launch.current;
      launch.current = undefined;
      open.current(path);
    }
  }, [signedIn]);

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
      if (disposed || !last) return;
      if (signedInRef.current) open.current(pathOf(last));
      else launch.current = pathOf(last);
    }).catch(() => undefined);
    return () => {
      disposed = true;
      remove?.();
    };
  }, []);
}
