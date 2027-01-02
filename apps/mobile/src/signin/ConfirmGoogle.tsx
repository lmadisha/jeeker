import { ApiError, getMe, type ClientOptions, type RequestError, type SocialProof } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { isPermitted, type MeResponse } from '@jeeker/shared';
import { useCallback, useEffect, useState } from 'react';

import { RequestState } from '../components/ScreenState';
import { useSession } from '../session';
import AddGoogle from './AddGoogle';
import Phone from './Phone';
import Pin from './Pin';
import { Body, Button, Screen, Title } from './ui';

/** Not when suspended or staff: the API refuses them, but only after the code. */
const mayAdd = (me: MeResponse) => !me.suspended && isPermitted(me, 'account.manage');

/**
 * After Google's dialog in Settings (S-16). The open session may be old, so the person proves again who they are: with a
 * code to the number or address that the account has.
 */
export default function ConfirmGoogle({ client, proof, onDone }: { client: ClientOptions; proof: SocialProof; onDone: () => void }) {
  const { phone: sentTo } = useSession();
  const [me, setMe] = useState<MeResponse>();
  const [error, setError] = useState<RequestError>();
  /** Not set on arrival. */
  const [step, setStep] = useState<{ email: boolean; codeSent?: boolean }>();
  const [fresh, setFresh] = useState<string>();

  // Never a saved copy: a code to an address that the account no longer has would open a new account.
  const read = useCallback(() => getMe({ ...client, liveOnly: true }), [client]);
  const load = useCallback(() => {
    setError(undefined);
    read().then(setMe).catch((e: unknown) => setError(e instanceof ApiError ? e : { code: 'unknown' }));
  }, [read]);
  useEffect(load, [load]);

  // Every account has one of the two (users_sign_in_identity).
  const address = me?.email_verified ? me.email : null;
  const email = !me?.phone || (!!step?.email && !!address);

  /** Once more just before the code counts: the account may have changed elsewhere. */
  async function stillMine() {
    const now = await read();
    setMe(now);
    const mine = mayAdd(now) && [now.phone, now.email_verified && now.email].includes(sentTo);
    if (!mine) setStep({ email });
    return mine;
  }

  const refused = !!me && !mayAdd(me);
  if (refused) return <Screen scroll>
    <Title>{en.settings.google.title}</Title>
    <Body>{en.signIn.socialAddFailed}</Body>
    <Button label={en.settings.back} onPress={onDone} />
  </Screen>;
  if (!me) return <Screen scroll>
    <RequestState loading={!error} error={error} retry={load} />
    {error && <Button quiet label={en.settings.back} onPress={onDone} />}
  </Screen>;
  if (fresh) return <AddGoogle token={fresh} ticket={proof} settings={{ account: me.id, onDone }} />;
  if (step?.codeSent) return <Pin confirm={{ stillMine, onToken: setFresh }} onBack={() => setStep({ email })} />;
  return <Phone key={String(email)} email={email} onBack={onDone} confirm={{
    target: (email ? address : me.phone)!,
    onSent: () => setStep({ email, codeSent: true }),
    useOther: me.phone && address ? () => setStep({ email: !email }) : undefined,
  }} />;
}
