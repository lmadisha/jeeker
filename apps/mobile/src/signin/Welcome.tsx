import { finishSocialSignIn, type SocialProof } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { apiBaseUrl } from '../config';
import { useSession } from '../session';
import GoogleButton, { useGoogleOffered } from './GoogleButton';
import { Body, Button, Screen, Title } from './ui';

/** S-01. With a ticket from Google it is the "One more step" page. */
export default function Welcome() {
  const router = useRouter();
  const { signIn, socialTicket, setSocialTicket } = useSession();
  const offered = useGoogleOffered();

  async function onProof(proof: SocialProof, current: () => boolean) {
    const answer = await finishSocialSignIn({ baseUrl: apiBaseUrl }, proof);
    if (!current()) return;
    if (answer.token) await signIn(answer.token);
    else setSocialTicket(proof);
  }

  return (
    <Screen scroll>
      <View />
      <Title>{socialTicket ? en.signIn.socialLinkTitle : en.signIn.welcomeTitle}</Title>
      <Body>{socialTicket ? en.signIn.socialLinkBody : en.signIn.welcomeBody}</Body>
      <Button label={en.signIn.continuePhone} onPress={() => router.push('/phone')} />
      {!socialTicket && <GoogleButton offered={offered} onProof={onProof} />}
      <Button quiet label={en.signIn.continueEmail} onPress={() => router.push('/sign-in-email')} />
      {socialTicket && <Button quiet label={en.signIn.socialLinkSkip} onPress={() => setSocialTicket()} />}
    </Screen>
  );
}
