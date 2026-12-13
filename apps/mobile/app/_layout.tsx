import { apiUnreachable, subscribeToApiReachability } from '@jeeker/api-client';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useState, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OfflineState } from '../src/components/ScreenState';
import { SessionProvider, useSession } from '../src/session';
import { usePushNavigation } from '../src/usePushNavigation';
import StartupScreen from '../src/StartupScreen';

void SplashScreen.preventAutoHideAsync();

const fill = { flex: 1 };

function PushNavigation() {
  usePushNavigation(!!useSession().token);
  return null;
}

function ConnectionNotice() {
  const offline = useSyncExternalStore(subscribeToApiReachability, apiUnreachable);
  return offline ? <SafeAreaView edges={['top']}><OfflineState /></SafeAreaView> : null;
}

export default function RootLayout() {
  const [ready, setReady] = useState(false);

  return (
    <SessionProvider>
      <PushNavigation />
      <View style={fill} onLayout={SplashScreen.hide}>
        <Stack
          screenOptions={{ headerShown: false }}
          screenLayout={({ children }) => (
            // The starter uses system fonts, so the first screen layout is the readiness signal.
            <View
              style={fill}
              onLayout={ready ? undefined : () => setReady(true)}
              importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'}
              accessibilityElementsHidden={!ready}
            >
              {ready && <ConnectionNotice />}
              {children}
            </View>
          )}
        />
        {!ready && <StartupScreen />}
      </View>
    </SessionProvider>
  );
}
