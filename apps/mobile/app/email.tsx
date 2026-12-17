import { en } from '@jeeker/i18n';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';

import { LoadingState, NotAllowedState } from '../src/components/ScreenState';
import { apiBaseUrl } from '../src/config';
import { EmailForm } from '../src/EmailForm';
import { useSession } from '../src/session';
import { Screen, Title } from '../src/signin/ui';

export default function EmailRoute() {
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const { token } = useSession();
  const client = useMemo(() => ({ baseUrl: apiBaseUrl, getToken: () => token ?? null }), [token]);

  if (!token) return <Screen>
    <Title>{en.email.title}</Title>
    {token === undefined ? <LoadingState label={en.signIn.loadingSession} />
      : <NotAllowedState message={en.errors.unauthenticated} href="/phone" label={en.signIn.start} />}
  </Screen>;

  return <EmailForm client={client} onDone={() => {
    if (from === 'action' && router.canGoBack()) router.back();
    else router.replace('/');
  }} />;
}
