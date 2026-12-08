'use client';

import { en } from '@jeeker/i18n';
import { useRouter } from 'next/navigation';

import { Body, Button, Screen, Title } from './ui';

/** W-equivalent of S-01 */
export default function Welcome() {
  const router = useRouter();
  return (
    <Screen>
      <Title>{en.signIn.welcomeTitle}</Title>
      <Body>{en.signIn.welcomeBody}</Body>
      <Button label={en.signIn.start} onClick={() => router.push('/phone')} />
    </Screen>
  );
}
