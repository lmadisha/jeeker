'use client';

import { ApiError, getMe, keyPerRequest, me, type SocialProof } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { apiBaseUrl } from '../config';
import { useSession } from '../session';
import { readSessionSlot } from '../token-storage';
import { Body, Button, ErrorText, Screen, Title } from './ui';

/** S-03, after the right code. `token` is the new session: nobody is signed in with it until the person has chosen. */
export default function AddGoogle({ token, ticket, settings }: {
  token: string;
  ticket: SocialProof;
  /** From Settings: the account that asked. It stays signed in as it was, and `token` only adds Google. */
  settings?: { account: string; onDone: () => void };
}) {
  const router = useRouter();
  const { signIn } = useSession();
  const [keyFor] = useState(keyPerRequest);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);
  const [error, setError] = useState<string>();
  const heading = useRef<HTMLDivElement>(null);
  /** What this browser had stored when the question came up. */
  const [slot] = useState(readSessionSlot);

  useEffect(() => heading.current?.focus(), [refused]);

  function done() {
    if (settings) return settings.onDone();
    signIn(token);
    router.replace('/');
  }

  async function add() {
    setBusy(true);
    setError(undefined);
    try {
      const client = { baseUrl: apiBaseUrl, getToken: () => token, liveOnly: true };
      // The number or address may have moved to another account since the code was sent.
      if (settings && (await getMe(client)).id !== settings.account) return setRefused(true);
      await me.social.add(client, ticket, keyFor(ticket));
      // Somebody may have signed in in another tab meanwhile. A late answer must not replace that.
      if (readSessionSlot() === slot) done();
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
