'use client';

import { en } from '@jeeker/i18n';

import { LoadingState } from './components/ScreenState';
import { useSession } from './session';
import SignedIn from './signin/SignedIn';
import { Screen } from './signin/ui';
import Welcome from './signin/Welcome';

export default function Home() {
  const { token } = useSession();
  if (token === undefined) {
    return (
      <Screen>
        <LoadingState label={en.signIn.loadingSession} />
      </Screen>
    );
  }
  return token ? <SignedIn token={token} /> : <Welcome />;
}
