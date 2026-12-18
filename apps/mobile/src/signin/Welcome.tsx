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
      <Button label={en.signIn.continuePhone} onPress={() => router.push('/phone')} />
      <Button quiet label={en.signIn.continueEmail} onPress={() => router.push('/sign-in-email')} />
    </Screen>
  );
}
