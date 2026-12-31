'use client';

import { ApiError, finishSocialSignIn, newIdempotencyKey } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { LoadingState } from '../components/ScreenState';
import { apiBaseUrl } from '../config';
import { useSession } from '../session';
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
  const [failure, setFailure] = useState<{ message: string; retry?: boolean }>();

  useEffect(() => {
    returned.current ??= readGoogleReturn();
    if (token === undefined) return;
    // Also the page that signIn() mounts again, when the ticket is used up.
    if (token) return router.replace('/');
    const { proof, cancelled } = returned.current;
    if (!proof) return setFailure({ message: cancelled ? en.signIn.socialCancelled : en.signIn.socialFailed });
    let active = true;
    request.current ??= finishSocialSignIn({ baseUrl: apiBaseUrl }, proof, key);
    request.current.then(
      (result) => {
        if (!active) return;
        if (result.token) signIn(result.token);
        else setSocialTicket(proof);
        router.replace('/');
      },
      (e: unknown) => {
        if (!active) return;
        const { status, code } = e instanceof ApiError ? e : { status: 0, code: 'unknown' };
        setFailure(status === 401 ? { message: en.signIn.socialFailed } : { message: errorText(code), retry: true });
      },
    );
    return () => { active = false; };
  }, [attempt, key, router, setSocialTicket, signIn, token]);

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
