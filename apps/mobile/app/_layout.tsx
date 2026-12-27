import { getMe } from '@jeeker/api-client';
import { fontFamily } from '@jeeker/design-tokens';
import display600 from '@jeeker/design-tokens/fonts/BricolageGrotesque-600.ttf';
import display700 from '@jeeker/design-tokens/fonts/BricolageGrotesque-700.ttf';
import { en } from '@jeeker/i18n';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { Fragment, useState, type ReactNode } from 'react';
import { StatusBar, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import AccountDeletionGate from '../src/AccountDeletionGate';
import { OfflineState } from '../src/components/ScreenState';
import { apiBaseUrl } from '../src/config';
import { useOffline } from '../src/connectivity';
import { MeProvider, PageGuard } from '../src/me';
import { OfflineWriteNotice } from '../src/offline-writes';
import { SessionProvider, useSession } from '../src/session';
import { usePushNavigation } from '../src/usePushNavigation';
import { useTheme } from '../src/signin/ui';
import StartupScreen from '../src/StartupScreen';

void SplashScreen.preventAutoHideAsync();

const fill = { flex: 1 };

function PushNavigation() {
  usePushNavigation();
  return null;
}

function ConnectionNotice() {
  const offline = useOffline();
  const { token, offlineQueue } = useSession();
  const retry = () => {
    void getMe({ baseUrl: apiBaseUrl, getToken: () => token ?? null, liveOnly: true }).catch(() => {});
  };
  return <SafeAreaView edges={offline ? ['top'] : []}>
    {offline && <OfflineState message={en.screenState.offlineBanner} retry={retry} />}
    <OfflineWriteNotice queue={offlineQueue} />
  </SafeAreaView>;
}

function SessionScreen({ children }: { children: ReactNode }) {
  const { sessionKey } = useSession();
  return <Fragment key={sessionKey}>{children}</Fragment>;
}

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const { scheme, colours } = useTheme();
  const background = { backgroundColor: colours.canvas };
  const [fontsLoaded, fontError] = useFonts({
    [fontFamily.display]: display600,
    [fontFamily.displayBold]: display700,
  });
  // The native splash stays until then. After a failure the headlines show in the system font.
  if (!fontsLoaded && !fontError) return null;

  return (
    <SessionProvider>
      <MeProvider>
        <PushNavigation />
        <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
        <View style={[fill, background]} onLayout={SplashScreen.hide}>
          <Stack
            screenOptions={{ headerShown: false, contentStyle: background }}
            screenLayout={({ children }) => (
              // The fonts have loaded or failed before anything is drawn, so the first screen layout is the readiness signal.
              <View
                style={fill}
                onLayout={ready ? undefined : () => setReady(true)}
                importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'}
                accessibilityElementsHidden={!ready}
              >
                <SessionScreen>
                  <AccountDeletionGate>
                    {ready && <ConnectionNotice />}
                    {children}
                  </AccountDeletionGate>
                </SessionScreen>
              </View>
            )}
          />
          {!ready && <StartupScreen />}
        </View>
        <PageGuard />
      </MeProvider>
    </SessionProvider>
  );
}
