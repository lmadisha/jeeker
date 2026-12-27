import { ApiError } from '@jeeker/api-client';
import { errorText, en } from '@jeeker/i18n';
import { accountStep, firstScreen, menuSide, type MeResponse } from '@jeeker/shared';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { LoadingState } from '../components/ScreenState';
import { signOutFailed, useMe } from '../me';
import SignOutButton from './SignOutButton';
import { Body, Button, ErrorText, Screen, Title } from './ui';

/** Landing after sign-in: the account checks, then the first screen of the side. */
export default function SignedIn() {
  const router = useRouter();
  const { reload, side } = useMe();
  const [account, setAccount] = useState<MeResponse>();
  const [error, setError] = useState<string>();
  const [suspended, setSuspended] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const step = account && accountStep(account);

  useEffect(() => {
    let active = true;
    setAccount(undefined);
    setSuspended(false);
    setError(undefined);
    reload().then(
      (me) => { if (active) setAccount(me); },
      (e: unknown) => {
        if (!active) return;
        if (e === signOutFailed) setError(en.push.signOutFailed);
        else if (e instanceof ApiError && e.code === 'account_suspended') setSuspended(true);
        // A 401 has signed out already.
        else if (!(e instanceof ApiError && e.status === 401)) setError(errorText(e instanceof ApiError ? e.code : 'unknown'));
      },
    );
    return () => { active = false; };
  }, [reload, attempt]);

  // Runs after the render that has the account, so `side` includes the remembered one.
  useEffect(() => {
    if (!account || step === 'suspended') return;
    if (step) return router.replace(step);
    const next = menuSide('/', account.types, side);
    // Returns to the tabs when they are below, where `replace` would add a second set.
    if (next) router.dismissTo(firstScreen(next));
  }, [account]);

  // A suspended account still gets GET /v1/me, so the app can say why everything else is refused.
  if (suspended || step === 'suspended') {
    return (
      <Screen scroll>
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
    <Screen scroll>
      <Title>{en.signIn.signedInTitle}</Title>
      <ErrorText>{error}</ErrorText>
      <Button label={en.signIn.verify} onPress={() => setAttempt(attempt + 1)} />
      <Button quiet label={en.help.title} onPress={() => router.push('/help')} />
      <SignOutButton />
    </Screen>
  );
}
