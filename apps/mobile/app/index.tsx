import { en } from '@jeeker/i18n';

import { LoadingState } from '../src/components/ScreenState';
import { useSession } from '../src/session';
import SignedIn from '../src/signin/SignedIn';
import { Screen } from '../src/signin/ui';
import Welcome from '../src/signin/Welcome';

export default function Index() {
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
