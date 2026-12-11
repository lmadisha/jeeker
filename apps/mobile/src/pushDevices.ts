import { ApiError, registerDevice, unregisterDevice } from '@jeeker/api-client';
import type { DeviceRegistration } from '@jeeker/shared';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { apiBaseUrl } from './config';

const tokensKey = 'push_device_tokens';
const askedKey = 'push_permission_requested';

async function getDevice(mayAsk: boolean, isSignedIn: () => boolean): Promise<DeviceRegistration | undefined> {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  const platform = Platform.OS;
  if (!projectId || (platform !== 'ios' && platform !== 'android')
    || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return;
  const { isDevice } = await import('expo-device');
  if (!isDevice || !isSignedIn()) return;

  const notifications = await import('expo-notifications');
  notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false,
    }),
  });
  if (platform === 'android') {
    await notifications.setNotificationChannelAsync('default', {
      name: 'Jeeker', importance: notifications.AndroidImportance.DEFAULT,
    });
  }

  let permission = await notifications.getPermissionsAsync();
  if (mayAsk && permission.status === 'undetermined' && permission.canAskAgain
    && !(await SecureStore.getItemAsync(askedKey)) && isSignedIn()) {
    await SecureStore.setItemAsync(askedKey, 'true');
    permission = await notifications.requestPermissionsAsync();
  }
  if (!permission.granted || !isSignedIn()) return;
  const { data: token } = await notifications.getExpoPushTokenAsync({ projectId });
  return { token, platform };
}

async function savedTokens(): Promise<string[]> {
  const saved = await SecureStore.getItemAsync(tokensKey);
  return saved ? JSON.parse(saved) as string[] : [];
}

export function usePushDevices(sessionToken: string | null | undefined, signedInNow: boolean) {
  const stopped = useRef(false);
  const registering = useRef<Promise<void> | undefined>(undefined);
  const [pushPending, setPushPending] = useState(false);

  useEffect(() => {
    if (!sessionToken) return;
    const client = { baseUrl: apiBaseUrl, getToken: () => sessionToken };
    let disposed = false;
    let resolving = false;
    let registered: string | undefined;

    const refresh = async () => {
      if (disposed || stopped.current || resolving) return;
      resolving = true;
      setPushPending(true);
      try {
        const device = await getDevice(signedInNow, () => !disposed && !stopped.current);
        if (!device || device.token === registered || disposed || stopped.current) return;
        const save = async () => {
          const prior = (await savedTokens()).filter((token) => token !== device.token);
          // Persist before sending so sign-out can clean up even if the PUT response is lost.
          await SecureStore.setItemAsync(tokensKey, JSON.stringify([...prior, device.token]));
          await registerDevice(client, device);
          for (const token of prior) await unregisterDevice(client, token);
          await SecureStore.setItemAsync(tokensKey, JSON.stringify([device.token]));
          registered = device.token;
        };
        const pending = save();
        registering.current = pending;
        try {
          await pending;
        } finally {
          if (registering.current === pending) registering.current = undefined;
        }
      } catch {
        // Retrying on foreground also handles an offline sign-in.
      } finally {
        resolving = false;
        if (!disposed) setPushPending(false);
      }
    };

    void refresh();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => {
      disposed = true;
      listener.remove();
    };
  }, [sessionToken, signedInNow]);

  const removePushDevices = useCallback(async () => {
    if (!sessionToken || stopped.current) return false;
    stopped.current = true;
    try {
      // Resolution may still be waiting on permission. Only a registration write needs draining.
      await registering.current?.catch(() => {});
      registering.current = undefined;
      const client = { baseUrl: apiBaseUrl, getToken: () => sessionToken };
      for (const token of await savedTokens()) {
        try {
          await unregisterDevice(client, token);
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 401)) throw error;
          // Keep the token for reconciliation after the next sign-in.
          return true;
        }
      }
      await SecureStore.deleteItemAsync(tokensKey);
      return true;
    } catch (error) {
      stopped.current = false;
      throw error;
    }
  }, [sessionToken]);

  useEffect(() => {
    if (!sessionToken) stopped.current = false;
  }, [sessionToken]);

  return { pushPending, removePushDevices };
}
