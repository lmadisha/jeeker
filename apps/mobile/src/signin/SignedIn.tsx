import { ApiError, getMe } from '@jeeker/api-client';
import { errorText, en } from '@jeeker/i18n';
import { isPermitted } from '@jeeker/shared';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { apiBaseUrl } from '../config';
import { NotificationBell } from '../Notifications';
import { useSession } from '../session';
import { Body, Button, ErrorText, Screen, Title } from './ui';

/** Landing after sign-in. Calls getMe; a 401 means the stored token is dead, so sign out. */
export default function SignedIn({ token }: { token: string }) {
  const router = useRouter();
  const { signOut } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string>();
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
        if (e instanceof ApiError && e.status === 401) void signOut().catch(() => setSignOutError(en.push.signOutFailed));
        else if (e instanceof ApiError && e.code === 'account_suspended') setSuspended(true);
        else setError(errorText(e instanceof ApiError ? e.code : 'unknown'));
      },
    );
  }, [token, attempt, signOut, router]);

  async function leave() {
    setSigningOut(true);
    setSignOutError(undefined);
    try {
      await signOut();
    } catch (error) {
      setSignOutError(error instanceof ApiError && error.code === 'network_error'
        ? errorText(error.code) : en.push.signOutFailed);
    } finally {
      setSigningOut(false);
    }
  }

  if (suspended) {
    return (
      <Screen scroll>
        <Title>{en.accountSuspended.title}</Title>
        <Body>{en.accountSuspended.body}</Body>
        <ErrorText>{signOutError}</ErrorText>
        <Button quiet label={signingOut ? en.push.signingOut : en.signIn.signOut} disabled={signingOut} onPress={() => void leave()} />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <Title>{en.signIn.signedInTitle}</Title>
      {(isClient || isWorker) && !error && <NotificationBell token={token} />}
      <ErrorText>{error}</ErrorText>
      {error ? <Button label={en.signIn.verify} onPress={() => setAttempt(attempt + 1)} /> : <Body>{en.appName}</Body>}
      {canVerifyId && !error && <Button quiet label={en.verifyId.title} onPress={() => router.push('/verify-id')} />}
      {isClient && !error && <Button label={en.signIn.postJob} onPress={() => router.push('/post-job')} />}
      {isClient && !error && <Button label={en.myJobs.title} onPress={() => router.push('/jobs')} />}
      {isWorker && !error && <Button label={en.forYou.title} onPress={() => router.push('/for-you')} />}
      {isWorker && !error && <Button label={en.browseJobs.title} onPress={() => router.push('/browse')} />}
      {isWorker && !error && <Button label={en.myApplications.title} onPress={() => router.push('/applications')} />}
      {isWorker && !error && <Button label={en.myProfile.title} onPress={() => router.push('/profile')} />}
      {isWorker && !error && <Button label={en.offerings.title} onPress={() => router.push('/offerings')} />}
      {isWorker && !error && <Button label={en.earnings.title} onPress={() => router.push('/earnings')} />}
      {isWorker && !error && <Button label={en.payoutAccount.title} onPress={() => router.push('/payout-account')} />}
      {(isClient || isWorker) && !error && <Button label={en.bookings.title} onPress={() => router.push('/bookings')} />}
      {(isClient || isWorker) && !error && <Button quiet label={en.chat.messages} onPress={() => router.push('/chats')} />}
      {(isClient || isWorker) && !error && <Button quiet label={en.push.account} onPress={() => router.push('/account')} />}
      <ErrorText>{signOutError}</ErrorText>
      <Button quiet label={signingOut ? en.push.signingOut : en.signIn.signOut} disabled={signingOut} onPress={() => void leave()} />
    </Screen>
  );
}
