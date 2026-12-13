import { en } from '@jeeker/i18n';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { Body, Button, Screen, Title } from './ui';

/** S-01 */
export default function Welcome() {
  const router = useRouter();
  return (
    <Screen scroll>
      <View />
      <Title>{en.signIn.welcomeTitle}</Title>
      <Body>{en.signIn.welcomeBody}</Body>
      <Button label={en.signIn.start} onPress={() => router.push('/phone')} />
    </Screen>
  );
}
