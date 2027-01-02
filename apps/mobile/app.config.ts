import type { ExpoConfig } from 'expo/config';
import { withAndroidManifest } from 'expo/config-plugins';

import { version } from '../../package.json';
import messages from '../../packages/i18n/src/en.json';

const androidPackage = process.env.EXPO_ANDROID_PACKAGE;
const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;

if (process.env.EAS_BUILD_PROFILE === 'production') {
  if (!androidPackage?.trim()) {
    throw new Error('EXPO_ANDROID_PACKAGE is required for the production EAS build.');
  }
  if (!projectId?.trim()) {
    throw new Error('EXPO_PUBLIC_EAS_PROJECT_ID is required for the production EAS build.');
  }
}

// Expo loads this file with plain Node, which cannot import the TypeScript token package.
// app.config.test.ts asserts these values equal the design tokens.
const config: ExpoConfig = {
  name: 'Jeeker',
  slug: 'jeeker',
  version,
  scheme: 'jeeker',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  extra: { eas: { projectId } },
  android: {
    package: androidPackage,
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

// A built app refuses plain http. Only the test app from GitHub needs it, for an API on the same computer.
const localApi = process.env.EXPO_PUBLIC_API_URL?.startsWith('http://localhost:');

export default localApi ? withAndroidManifest(config, (android) => {
  const [application] = android.modResults.manifest.application ?? [];
  if (!application) throw new Error('The Android manifest has no application.');
  application.$['android:usesCleartextTraffic'] = 'true';
  return android;
}) : config;
