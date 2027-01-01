'use client';

import { ApiError, finishSocialSignIn, newIdempotencyKey, type SocialProof } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { LoadingState } from '../components/ScreenState';
import { apiBaseUrl } from '../config';
import { useSession } from '../session';
import ConfirmGoogle from './ConfirmGoogle';
import { readGoogleReturn } from './google';
import { Button, ErrorText, Screen, Title } from './ui';

/** `/oauth-return`: where the browser lands after Google. */
export default function OAuthReturn() {
  const router = useRouter();
  const { token, signIn, setSocialTicket } = useSession();
  // Both refs: React runs effects twice in development, and the ticket is read and sent only once.
  const returned = useRef<ReturnType<typeof readGoogleReturn>>(undefined);
  const request = useRef<ReturnType<typeof finishSocialSignIn>>(undefined);
  const [key] = useState(newIdempotencyKey);
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState<{ account: string; proof?: SocialProof }>();
  const [failure, setFailure] = useState<{ message: string; retry?: boolean }>();

  useEffect(() => {
    // First the stored session: reading it mounts this page again, and the answer can be read only once.
    if (token === undefined) return;
    returned.current ??= readGoogleReturn();
    const { proof, cancelled, account } = returned.current;
    if (token || account) {
      if (token && account) setAdding({ account, proof });
      // Without an account also the page that signIn() mounts again, when the ticket is used up. With one and
      // nobody signed in, the answer is forgotten: sign-in must not start from it.
      else router.replace('/');
      return;
    }
    if (!proof) return setFailure({ message: cancelled ? en.signIn.socialCancelled : en.signIn.socialFailed });
    let active = true;
    request.current ??= finishSocialSignIn({ baseUrl: apiBaseUrl }, proof, key);
    request.current.then((result) => {
      if (!active) return;
      if (result.token) signIn(result.token);
      else setSocialTicket(proof);
      router.replace('/');
    }).catch((e: unknown) => {
      if (!active) return;
      const { status, code } = e instanceof ApiError ? e : { status: 0, code: 'unknown' };
      setFailure(status === 401 ? { message: en.signIn.socialFailed } : { message: errorText(code), retry: true });
    });
    return () => { active = false; };
  }, [attempt, key, router, setSocialTicket, signIn, token]);

  if (adding) return <ConfirmGoogle {...adding} />;
  if (!failure) {
    return (
      <Screen>
        <LoadingState label={en.signIn.socialFinishing} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>{en.appName}</Title>
      <ErrorText>{failure.message}</ErrorText>
      {failure.retry && (
        <Button label={en.screenState.retry} onClick={() => {
          request.current = undefined;
          setFailure(undefined);
          setAttempt(attempt + 1);
        }} />
      )}
      <Button quiet={failure.retry} label={en.push.back} onClick={() => router.replace('/')} />
    </Screen>
  );
}
