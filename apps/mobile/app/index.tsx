import { en } from '@jeeker/i18n';

import { useSession } from '../src/session';
import SignedIn from '../src/signin/SignedIn';
import { Body, Screen } from '../src/signin/ui';
import Welcome from '../src/signin/Welcome';

export default function Index() {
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
