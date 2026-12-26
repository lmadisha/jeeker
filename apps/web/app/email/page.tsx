'use client';

import { en } from '@jeeker/i18n';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';

import { LoadingState, NotAllowedState } from '../../src/components/ScreenState';
import { apiBaseUrl } from '../../src/config';
import { EmailForm } from '../../src/EmailForm';
import { useSession } from '../../src/session';
import { Screen, Title } from '../../src/signin/ui';

export default function EmailPage() {
  const router = useRouter();
  const { token } = useSession();
  const client = useMemo(() => ({ baseUrl: apiBaseUrl, getToken: () => token ?? null }), [token]);

  if (!token) return <Screen>
    <Title>{en.email.title}</Title>
    {token === undefined ? <LoadingState label={en.signIn.loadingSession} />
      : <NotAllowedState message={en.errors.unauthenticated} href="/phone" label={en.signIn.start} />}
  </Screen>;

  // An action opened this page, so there is a page to return to.
  const fromAction = new URLSearchParams(window.location.search).get('from') === 'action' && window.history.length > 1;
  const leave = () => {
    if (fromAction) router.back();
    else router.replace('/');
  };
  return <EmailForm client={client} onDone={leave} onBack={fromAction ? leave : undefined} backLabel={en.push.back} />;
}
