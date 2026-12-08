import { en } from '@jeeker/i18n';
import { Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function Home() {
  return (
    <SafeAreaView>
      <Text>{en.appName}</Text>
    </SafeAreaView>
  );
}
