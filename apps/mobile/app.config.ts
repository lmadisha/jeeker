import type { ExpoConfig } from 'expo/config';

import messages from '../../packages/i18n/src/en.json';

// Expo loads this file with plain Node, which cannot import the TypeScript token package.
// app.config.test.ts asserts these values equal the design tokens.
const config: ExpoConfig = {
  name: 'Jeeker',
  slug: 'jeeker',
  scheme: 'jeeker',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  extra: { eas: { projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID } },
  android: {
    package: process.env.EXPO_ANDROID_PACKAGE,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON,
  },
  plugins: [
    'expo-router',
    'expo-notifications',
    ['expo-location', { locationWhenInUsePermission: 'Jeeker uses your location to fill in where a job is.' }],
    ['expo-image-picker', { photosPermission: messages.details.photoPermissionUsage, cameraPermission: messages.bookings.cameraUsage, microphonePermission: false }],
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
