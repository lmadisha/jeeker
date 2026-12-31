'use client';

import { ApiError, keyPerRequest, me, type SocialProof } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { apiBaseUrl } from '../config';
import { useSession } from '../session';
import { Body, Button, ErrorText, Screen, Title } from './ui';

/** S-03, after the right code. `token` is the new session: nobody is signed in with it until the person has chosen. */
export default function AddGoogle({ token, ticket }: { token: string; ticket: SocialProof }) {
  const router = useRouter();
  const { signIn } = useSession();
  const [keyFor] = useState(keyPerRequest);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);
  const [error, setError] = useState<string>();
  const heading = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);

  useEffect(() => heading.current?.focus(), [refused]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function done() {
    signIn(token);
    router.replace('/');
  }

  async function add() {
    setBusy(true);
    setError(undefined);
    try {
      await me.social.add({ baseUrl: apiBaseUrl, getToken: () => token }, ticket, keyFor(ticket));
      // SessionProvider remounts on a sign-in in another tab. A late answer must not replace it.
      if (mounted.current) done();
    } catch (e) {
      const { status, code } = e instanceof ApiError ? e : { status: 0, code: 'unknown' };
      if ([403, 409, 422].includes(status)) setRefused(true);
      else setError(errorText(code));
      setBusy(false);
    }
  }

  return (
    <Screen>
      <div tabIndex={-1} ref={heading}><Title>{en.signIn.socialAddTitle}</Title></div>
      {refused ? (
        <>
          <ErrorText>{en.signIn.socialAddFailed}</ErrorText>
          <Button label={en.signIn.verify} onClick={done} />
        </>
      ) : (
        <>
          <Body>{en.signIn.socialAddBody}</Body>
          <ErrorText>{error}</ErrorText>
          <Button action="write" label={en.signIn.socialAdd} onClick={add} disabled={busy} />
          <Button quiet label={en.signIn.socialAddSkip} onClick={done} disabled={busy} />
        </>
      )}
    </Screen>
  );
}
