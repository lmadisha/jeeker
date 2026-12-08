import type { ExpoConfig } from 'expo/config';

// Expo loads this file with plain Node, which cannot import the TypeScript token package.
// app.config.test.ts asserts these values equal the design tokens.
const config: ExpoConfig = {
  name: 'Jeeker',
  slug: 'jeeker',
  scheme: 'jeeker',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  plugins: [
    'expo-router',
    ['expo-location', { locationWhenInUsePermission: 'Jeeker uses your location to fill in where a job is.' }],
    [
      'expo-splash-screen',
      {
        image: './assets/splash-light.png',
        imageWidth: 120,
        backgroundColor: '#FFFFFF',
        dark: {
          image: './assets/splash-dark.png',
          backgroundColor: '#000000',
        },
      },
    ],
  ],
};

export default config;
