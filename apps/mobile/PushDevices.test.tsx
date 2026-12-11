// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { usePushDevices } from './src/pushDevices';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client');

const mocks = vi.hoisted(() => ({
  register: vi.fn(),
  remove: vi.fn(),
  expoToken: vi.fn(),
  permission: vi.fn(),
  requestPermission: vi.fn(),
  foreground: undefined as (() => void) | undefined,
  storage: new Map<string, string>(),
}));

vi.mock('@jeeker/api-client', () => ({
  ApiError: Error, registerDevice: mocks.register, unregisterDevice: mocks.remove,
}));
vi.mock('expo-constants', () => ({
  default: { expoConfig: { extra: { eas: { projectId: 'synthetic-project' } } } },
  ExecutionEnvironment: { StoreClient: 'storeClient' },
}));
vi.mock('expo-device', () => ({ isDevice: true }));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  setNotificationHandler: vi.fn(),
  setNotificationChannelAsync: vi.fn(),
  getPermissionsAsync: mocks.permission,
  requestPermissionsAsync: mocks.requestPermission,
  getExpoPushTokenAsync: mocks.expoToken,
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mocks.storage.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { mocks.storage.set(key, value); },
  deleteItemAsync: async (key: string) => { mocks.storage.delete(key); },
}));
vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  AppState: {
    addEventListener(_event: string, callback: (state: string) => void) {
      mocks.foreground = () => callback('active');
      return { remove: () => { mocks.foreground = undefined; } };
    },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.storage.clear();
  mocks.permission.mockResolvedValue({ granted: false, status: 'undetermined', canAskAgain: true });
  mocks.requestPermission.mockResolvedValue({ granted: true, status: 'granted' });
  mocks.expoToken.mockResolvedValue({ data: 'ExpoPushToken[first]' });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

afterEach(() => vi.unstubAllGlobals());

async function mount(verify: (render: (session: string | null, signedInNow: boolean) => Promise<void>,
  cleanup: () => Promise<boolean>) => Promise<void>) {
  const root = createRoot(document.createElement('div'));
  let cleanup!: () => Promise<boolean>;
  function Harness({ session, signedInNow }: { session: string | null; signedInNow: boolean }) {
    const state = usePushDevices(session, signedInNow);
    cleanup = state.removePushDevices;
    return null;
  }
  try {
    await verify(
      async (session, signedInNow) => {
        await act(async () => root.render(<Harness session={session} signedInNow={signedInNow} />));
      },
      () => cleanup(),
    );
  } finally {
    await act(async () => root.unmount());
  }
}

test('a restored session does not prompt at launch, while fresh sign-in prompts once', async () => {
  await mount(async (render) => {
    await render('restored-session', false);
    expect(mocks.requestPermission).not.toHaveBeenCalled();
    expect(mocks.register).not.toHaveBeenCalled();

    await render('new-session', true);
    expect(mocks.requestPermission).toHaveBeenCalledOnce();
    expect(mocks.register).toHaveBeenCalledWith(expect.anything(), {
      platform: 'android', token: 'ExpoPushToken[first]',
    });
    await act(async () => mocks.foreground?.());
    expect(mocks.requestPermission).toHaveBeenCalledOnce();
  });
});

test('refresh replaces a rotated token, and sign-out deletes the current registration', async () => {
  mocks.permission.mockResolvedValue({ granted: true, status: 'granted' });
  await mount(async (render, signOut) => {
    await render('session', false);
    await act(async () => mocks.foreground?.());
    expect(mocks.register).toHaveBeenCalledOnce();
    mocks.expoToken.mockResolvedValue({ data: 'ExpoPushToken[rotated]' });
    await act(async () => mocks.foreground?.());
    expect(mocks.register).toHaveBeenLastCalledWith(expect.anything(), {
      platform: 'android', token: 'ExpoPushToken[rotated]',
    });
    expect(mocks.remove).toHaveBeenLastCalledWith(expect.anything(), 'ExpoPushToken[first]');
    await expect(signOut()).resolves.toBe(true);
    expect(mocks.remove).toHaveBeenLastCalledWith(expect.anything(), 'ExpoPushToken[rotated]');
  });
});
