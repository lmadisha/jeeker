'use client';

import { requestPin } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { E164_PATTERN, normalizePhone } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { apiBaseUrl } from '../config';
import { useSession } from '../session';
import { Body, Button, ErrorText, Field, Screen, Title } from './ui';

/** S-02 */
export default function Phone() {
  const router = useRouter();
  const { startPin } = useSession();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const phone = normalizePhone(value);
    if (!E164_PATTERN.test(phone)) return setError(errorText('validation_failed'));
    setBusy(true);
    setError(undefined);
    try {
      await requestPin({ baseUrl: apiBaseUrl }, phone);
      startPin(phone);
      router.push('/pin');
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'unknown';
      const wait = (e as { details?: { retry_after_seconds?: number } }).details?.retry_after_seconds;
      if (code === 'pin_resend_too_soon' && wait) {
        // A PIN was sent a moment ago: go on to the PIN screen and count down the rest.
        startPin(phone, wait);
        router.push('/pin');
      } else setError(errorText(code));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <form onSubmit={submit} style={{ display: 'contents' }}>
        <Title>{en.signIn.phoneTitle}</Title>
        <Body>{en.signIn.phoneBody}</Body>
        <Field
          label={en.signIn.phoneLabel}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="+27 82 123 4567"
          error={!!error}
        />
        <Body>{en.signIn.phoneHint}</Body>
        <ErrorText>{error}</ErrorText>
        <Button submit label={busy ? en.signIn.sending : en.signIn.sendPin} disabled={busy} />
      </form>
    </Screen>
  );
}
