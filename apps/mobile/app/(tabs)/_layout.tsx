import { Tabs } from 'expo-router/js-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useTheme } from '../../src/signin/ui';
import TabBar from '../../src/TabBar';

// The router shows only the pages that are named here.
const pages = ['for-you', 'browse', 'jobs/index', 'bookings/index', 'chats/index', 'earnings', 'payments/index', 'profile'];

export default function TabsLayout() {
  const { colours } = useTheme();
  return (
    <Tabs
      backBehavior="history"
      tabBar={() => <TabBar />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colours.canvas } }}
      // Each tab measures its own frame, so the bar and the page do not both add the bottom inset.
      screenLayout={({ children }) => <SafeAreaProvider>{children}</SafeAreaProvider>}
    >
      {pages.map((name) => <Tabs.Screen key={name} name={name} />)}
    </Tabs>
  );
}
