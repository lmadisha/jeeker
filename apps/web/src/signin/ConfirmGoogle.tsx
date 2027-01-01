'use client';

import { ApiError, getMe, type RequestError, type SocialProof } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import type { MeResponse } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import { RequestState } from '../components/ScreenState';
import { apiBaseUrl } from '../config';
import { useSession } from '../session';
import AddGoogle from './AddGoogle';
import Phone from './Phone';
import Pin from './Pin';
import { Body, Button, Screen, Title } from './ui';

/**
 * Back from Google after "Continue with Google" in Settings (S-16). The open session may be old, so the person proves
 * again who they are: with a code to the number or address that the account has.
 */
export default function ConfirmGoogle({ account, proof }: { account: string; proof?: SocialProof }) {
  const router = useRouter();
  const { token } = useSession();
  const [me, setMe] = useState<MeResponse>();
  const [error, setError] = useState<RequestError>();
  const [byEmail, setByEmail] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [fresh, setFresh] = useState<string>();
  const toSettings = () => router.replace('/settings');

  // Never a saved copy: a code to an address that the account no longer has would open a new account.
  const load = useCallback(() => {
    setError(undefined);
    getMe({ baseUrl: apiBaseUrl, getToken: () => token ?? null, liveOnly: true })
      .then(setMe)
      .catch((e: unknown) => setError(e instanceof ApiError ? e : { code: 'unknown' }));
  }, [token]);
  useEffect(load, [load]);

  // Somebody else signed in while Google's page was open.
  const stranger = !!me && me.id !== account;
  useEffect(() => { if (stranger) router.replace('/'); }, [router, stranger]);

  if (!proof) return <Screen>
    <Title>{en.settings.google.title}</Title>
    <Body>{en.settings.google.notAdded}</Body>
    <Button label={en.settings.back} onClick={toSettings} />
  </Screen>;
  if (!me || stranger) return <Screen>
    <RequestState loading={!error} error={error} retry={load} />
    {error && <Button quiet label={en.settings.back} onClick={toSettings} />}
  </Screen>;
  if (fresh) return <AddGoogle token={fresh} ticket={proof} settings={{ account, onDone: toSettings }} />;
  if (codeSent) return <Pin onToken={setFresh} onBack={() => setCodeSent(false)} />;

  // Every account has one of the two (users_sign_in_identity).
  const address = me.email_verified ? me.email : null;
  const email = !me.phone || (byEmail && !!address);
  return <Phone key={String(email)} email={email} onBack={toSettings} confirm={{
    target: (email ? address : me.phone)!,
    onSent: () => setCodeSent(true),
    useOther: me.phone && address ? () => setByEmail(!email) : undefined,
  }} />;
}
