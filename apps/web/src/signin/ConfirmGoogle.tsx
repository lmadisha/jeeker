'use client';

import { ApiError, getMe, type RequestError, type SocialProof } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { isPermitted, type MeResponse } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import { RequestState } from '../components/ScreenState';
import { apiBaseUrl } from '../config';
import { useSession } from '../session';
import AddGoogle from './AddGoogle';
import Phone from './Phone';
import Pin from './Pin';
import { Body, Button, Screen, Title } from './ui';

/** Not when suspended or staff: the API refuses them, but only after the code. */
const mayAdd = (me: MeResponse) => !me.suspended && isPermitted(me, 'account.manage');

/**
 * Back from Google after "Continue with Google" in Settings (S-16). The open session may be old, so the person proves
 * again who they are: with a code to the number or address that the account has.
 */
export default function ConfirmGoogle({ account, proof }: { account: string; proof?: SocialProof }) {
  const router = useRouter();
  const { token, phone: sentTo } = useSession();
  const [me, setMe] = useState<MeResponse>();
  const [error, setError] = useState<RequestError>();
  /** Not set on arrival. */
  const [step, setStep] = useState<{ email: boolean; codeSent?: boolean }>();
  const [fresh, setFresh] = useState<string>();
  const toSettings = () => router.replace('/settings');

  // Never a saved copy: a code to an address that the account no longer has would open a new account.
  const read = useCallback(() => getMe({ baseUrl: apiBaseUrl, getToken: () => token ?? null, liveOnly: true }), [token]);
  const load = useCallback(() => {
    setError(undefined);
    read().then(setMe).catch((e: unknown) => setError(e instanceof ApiError ? e : { code: 'unknown' }));
  }, [read]);
  useEffect(load, [load]);

  // Somebody else signed in while Google's page was open.
  const stranger = !!me && me.id !== account;
  useEffect(() => { if (stranger) router.replace('/'); }, [router, stranger]);

  // Every account has one of the two (users_sign_in_identity).
  const address = me?.email_verified ? me.email : null;
  const email = !me?.phone || (!!step?.email && !!address);

  /** Once more just before the code counts: the account may have changed in another tab. */
  async function stillMine() {
    const now = await read();
    setMe(now);
    const mine = mayAdd(now) && [now.phone, now.email_verified && now.email].includes(sentTo);
    if (!mine) setStep({ email });
    return mine;
  }

  const refused = !!me && !mayAdd(me);
  if (!proof || refused) return <Screen>
    <Title>{en.settings.google.title}</Title>
    <Body>{refused ? en.signIn.socialAddFailed : en.settings.google.notAdded}</Body>
    <Button label={en.settings.back} onClick={toSettings} />
  </Screen>;
  if (!me || stranger) return <Screen>
    <RequestState loading={!error} error={error} retry={load} />
    {error && <Button quiet label={en.settings.back} onClick={toSettings} />}
  </Screen>;
  if (fresh) return <AddGoogle token={fresh} ticket={proof} settings={{ account, onDone: toSettings }} />;
  if (step?.codeSent) return <Pin confirm={{ stillMine, onToken: setFresh }} onBack={() => setStep({ email })} />;
  return <Phone key={String(email)} email={email} onBack={toSettings} confirm={{
    target: (email ? address : me.phone)!,
    focus: !!step,
    onSent: () => setStep({ email, codeSent: true }),
    useOther: me.phone && address ? () => setStep({ email: !email }) : undefined,
  }} />;
}
