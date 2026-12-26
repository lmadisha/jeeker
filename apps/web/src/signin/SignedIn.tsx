'use client';

import { ApiError } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { accountStep, firstScreen, menuSide } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { LoadingState } from '../components/ScreenState';
import { useMe } from '../me';
import SignOutButton from './SignOutButton';
import { Body, Button, ErrorText, Screen, Title } from './ui';

/** `/` for someone signed in: check the account, then open the next sign-up step or the first screen. */
export default function SignedIn() {
  const router = useRouter();
  const { reload, side } = useMe();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [suspended, setSuspended] = useState(false);

  useEffect(() => {
    let active = true;
    setError(undefined);
    reload().then(
      (me) => {
        if (!active) return;
        // A suspended account still gets GET /v1/me, so the app can say why everything else is refused.
        const step = accountStep(me);
        if (step === 'suspended') setSuspended(true);
        else router.replace(step ?? firstScreen(menuSide('/', me.types, side)!));
      },
      (e: unknown) => {
        // The provider signs out on a 401.
        if (!active || (e instanceof ApiError && e.status === 401)) return;
        if (e instanceof ApiError && e.code === 'account_suspended') setSuspended(true);
        else setError(errorText(e instanceof ApiError ? e.code : 'unknown'));
      },
    );
    return () => { active = false; };
  }, [attempt, reload, router]);

  if (suspended) {
    return (
      <Screen>
        <Title>{en.accountSuspended.title}</Title>
        <Body>{en.accountSuspended.body}</Body>
        <SignOutButton />
      </Screen>
    );
  }

  if (!error) {
    return (
      <Screen>
        <LoadingState label={en.signIn.loadingSession} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>{en.signIn.signedInTitle}</Title>
      <ErrorText>{error}</ErrorText>
      <Button label={en.signIn.verify} onClick={() => setAttempt(attempt + 1)} />
      <Button quiet label={en.help.title} onClick={() => router.push('/help')} />
      <SignOutButton />
    </Screen>
  );
}
