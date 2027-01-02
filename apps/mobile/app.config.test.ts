import { existsSync } from 'node:fs';

import { dark, light, size } from '@jeeker/design-tokens';
import { afterEach, expect, test, vi } from 'vitest';

import { version } from '../../package.json';
import config from './app.config';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

test('uses the root release version', () => {
  expect(config.version).toBe(version);
});

test.each(['EXPO_ANDROID_PACKAGE', 'EXPO_PUBLIC_EAS_PROJECT_ID'])(
  'requires %s for the production profile',
  async (missingVariable) => {
    vi.stubEnv('EAS_BUILD_PROFILE', 'production');
    vi.stubEnv('EXPO_ANDROID_PACKAGE', 'com.example.jeeker');
    vi.stubEnv('EXPO_PUBLIC_EAS_PROJECT_ID', '00000000-0000-4000-8000-000000000000');
    vi.stubEnv(missingVariable, undefined);
    vi.resetModules();

    await expect(import('./app.config')).rejects.toThrow(missingVariable);
  },
);

test('allows preview configuration without production identifiers', async () => {
  vi.stubEnv('EAS_BUILD_PROFILE', 'preview');
  vi.stubEnv('EXPO_ANDROID_PACKAGE', undefined);
  vi.stubEnv('EXPO_PUBLIC_EAS_PROJECT_ID', undefined);
  vi.resetModules();

  await expect(import('./app.config')).resolves.toHaveProperty('default.version', version);
});

test('only an API on this computer may use plain http', async () => {
  const manifestChange = async (url?: string) => {
    vi.stubEnv('EXPO_PUBLIC_API_URL', url);
    vi.resetModules();
    const { default: loaded } = await import('./app.config');
    return (loaded as { mods?: { android?: { manifest?: unknown } } }).mods?.android?.manifest;
  };

  expect(await manifestChange('http://localhost:3001')).toBeTypeOf('function');
  for (const url of ['https://api.example.test', 'http://api.example.test', undefined]) {
    expect(await manifestChange(url)).toBeUndefined();
  }
});

test('configures native splash marks and token canvas colours for both appearances', () => {
  const plugin = config.plugins?.find(
    (entry) => Array.isArray(entry) && entry[0] === 'expo-splash-screen',
  );

  expect(plugin).toEqual([
    'expo-splash-screen',
    expect.objectContaining({
      image: './assets/splash-light.png',
      imageWidth: size.startupMark,
      backgroundColor: light.canvas,
      dark: { image: './assets/splash-dark.png', backgroundColor: dark.canvas },
    }),
  ]);

  for (const name of ['splash-light.png', 'splash-dark.png', 'icon.png']) {
    expect(existsSync(new URL(`./assets/${name}`, import.meta.url))).toBe(true);
  }
});

test('includes the native notification configuration', () => {
  expect(config.plugins).toContain('expo-notifications');
});
