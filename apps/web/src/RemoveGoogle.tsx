'use client';

import { ApiError, keyPerRequest, me as account, type ClientOptions } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import type { MeResponse } from '@jeeker/shared';
import { useState } from 'react';

import { Body, Button, ErrorText, Screen, Title } from './signin/ui';

const t = en.settings.google;

/** S-16: asks before Google goes, and says how the person signs in afterwards. */
export default function RemoveGoogle({ client, me, onDone, onBack }: {
  client: ClientOptions; me: MeResponse;
  /** `unsure`: kept after a failed try. Without an answer Google may be gone all the same. */
  onDone: (result: 'removed' | 'unsure') => void;
  onBack: () => void;
}) {
  const [keyFor] = useState(keyPerRequest);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const address = me.email_verified ? me.email : null;

  async function remove() {
    setBusy(true);
    setError(undefined);
    try {
      await account.social.remove(client, 'google', keyFor('google'));
      onDone('removed');
    } catch (e) {
      setError(errorText(e instanceof ApiError ? e.code : 'unknown'));
      setBusy(false);
    }
  }

  return <Screen>
    <Title focus>{t.confirmTitle}</Title>
    <Body>{me.phone && address
      ? t.codeToBoth.replace('{phone}', () => me.phone!).replace('{email}', () => address)
      : t.codeTo.replace('{target}', () => me.phone ?? address ?? '')}</Body>
    <Body>{t.devices}</Body>
    <ErrorText>{error}</ErrorText>
    <Button action="write" destructive label={t.remove} onClick={remove} disabled={busy} />
    <Button quiet label={t.keep} onClick={error ? () => onDone('unsure') : onBack} disabled={busy} />
  </Screen>;
}
