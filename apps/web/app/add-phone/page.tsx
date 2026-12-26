'use client';

import { en } from '@jeeker/i18n';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { LoadingState, NotAllowedState } from '../../src/components/ScreenState';
import { useSession } from '../../src/session';
import Phone from '../../src/signin/Phone';
import Pin from '../../src/signin/Pin';
import { Screen, Title } from '../../src/signin/ui';

export default function AddPhone() {
  const router = useRouter();
  const { token } = useSession();
  const [codeStep, setCodeStep] = useState(false);

  if (!token) return <Screen>
    <Title>{en.signIn.addPhoneTitle}</Title>
    {token === undefined ? <LoadingState label={en.signIn.loadingSession} />
      : <NotAllowedState message={en.errors.unauthenticated} href="/" label={en.signIn.start} />}
  </Screen>;
  return codeStep ? <Pin onPhoneVerified={() => router.back()} onBack={() => setCodeStep(false)} />
    : <Phone onPhoneCode={() => setCodeStep(true)} onBack={() => router.back()} />;
}
