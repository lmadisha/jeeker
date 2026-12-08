'use client';

import { en } from '@jeeker/i18n';

import { useSession } from './session';
import SignedIn from './signin/SignedIn';
import { Body, Screen } from './signin/ui';
import Welcome from './signin/Welcome';

export default function Home() {
  const { token } = useSession();
  if (token === undefined) {
    return (
      <Screen>
        <Body>{en.signIn.loadingSession}</Body>
      </Screen>
    );
  }
  return token ? <SignedIn token={token} /> : <Welcome />;
}
