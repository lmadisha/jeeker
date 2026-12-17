'use client';

import { ApiError, getMe } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { isPermitted } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { apiBaseUrl } from '../config';
import { NotificationBell } from '../Notifications';
import { useSession } from '../session';
import { Body, Button, ErrorText, Screen, Title } from './ui';

/** Landing after sign-in. Calls getMe; a 401 means the stored token is dead, so sign out. */
export default function SignedIn({ token }: { token: string }) {
  const router = useRouter();
  const { signOut } = useSession();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [isClient, setIsClient] = useState(false);
  const [isWorker, setIsWorker] = useState(false);
  const [canVerifyId, setCanVerifyId] = useState(false);
  const [suspended, setSuspended] = useState(false);

  useEffect(() => {
    setError(undefined);
    getMe({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      (me) => {
        // A suspended account still gets GET /v1/me, so the app can say why everything else is refused.
        setSuspended(me.suspended);
        if (me.suspended) return;
        // Complete each onboarding step before showing the role's actions.
        if (me.types.length === 0) return router.replace('/choose-role');
        if (!me.details_complete) return router.replace('/basic-details');
        if (me.email === null) return router.replace('/email');
        setIsClient(me.types.includes('client'));
        setIsWorker(me.types.includes('worker'));
        setCanVerifyId(me.level === 1 && isPermitted(me, 'account.verify_id'));
      },
      (e: unknown) => {
        if (e instanceof ApiError && e.status === 401) signOut();
        else if (e instanceof ApiError && e.code === 'account_suspended') setSuspended(true);
        else setError(errorText(e instanceof ApiError ? e.code : 'unknown'));
      },
    );
  }, [token, attempt, signOut, router]);

  if (suspended) {
    return (
      <Screen>
        <Title>{en.accountSuspended.title}</Title>
        <Body>{en.accountSuspended.body}</Body>
        <Button quiet label={en.signIn.signOut} onClick={signOut} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>{en.signIn.signedInTitle}</Title>
      {(isClient || isWorker) && !error && <NotificationBell token={token} />}
      <ErrorText>{error}</ErrorText>
      {error ? <Button label={en.signIn.verify} onClick={() => setAttempt(attempt + 1)} /> : <Body>{en.appName}</Body>}
      {canVerifyId && !error && <Button quiet label={en.verifyId.title} onClick={() => router.push('/verify-id')} />}
      {isClient && !error && <Button label={en.signIn.postJob} onClick={() => router.push('/post-job')} />}
      {isClient && !error && <Button label={en.myJobs.title} onClick={() => router.push('/jobs')} />}
      {isWorker && !error && <Button label={en.forYou.title} onClick={() => router.push('/for-you')} />}
      {isWorker && !error && <Button label={en.browseJobs.title} onClick={() => router.push('/browse')} />}
      {isWorker && !error && <Button label={en.myApplications.title} onClick={() => router.push('/applications')} />}
      {isWorker && !error && <Button label={en.myProfile.title} onClick={() => router.push('/profile')} />}
      {isWorker && !error && <Button label={en.offerings.title} onClick={() => router.push('/offerings')} />}
      {isWorker && !error && <Button label={en.earnings.title} onClick={() => router.push('/earnings')} />}
      {isWorker && !error && <Button label={en.payoutAccount.title} onClick={() => router.push('/payout-account')} />}
      {(isClient || isWorker) && !error && <Button label={en.bookings.title} onClick={() => router.push('/bookings')} />}
      {(isClient || isWorker) && !error && <Button quiet label={en.chat.messages} onClick={() => router.push('/chats')} />}
      {!error && <Button quiet label={en.settings.title} onClick={() => router.push('/settings')} />}
      <Button quiet label={en.help.title} onClick={() => router.push('/help')} />
      <Button quiet label={en.signIn.signOut} onClick={signOut} />
    </Screen>
  );
}
