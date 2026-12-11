import { existsSync } from 'node:fs';

import { dark, light, size } from '@jeeker/design-tokens';
import { expect, test } from 'vitest';

import config from './app.config';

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
