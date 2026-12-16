import { createSession, requestPin } from '@jeeker/api-client';
import { errorText, en } from '@jeeker/i18n';
import { PIN_LENGTH, PIN_RESEND_WAIT_SECONDS } from '@jeeker/shared';
import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { LoadingState } from '../components/ScreenState';
import { apiBaseUrl } from '../config';
import { useSession } from '../session';
import { Body, Button, ErrorText, Field, Screen, Title } from './ui';

/** S-03 */
export default function Pin() {
  const router = useRouter();
  const { phone, resendWait, signIn, startPin } = useSession();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(resendWait);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  // The number lives in memory only, so a restart on this screen goes back to S-02.
  if (!phone) return <Redirect href="/phone" />;

  async function verify() {
    if (pin.length !== PIN_LENGTH) return setError(errorText('validation_failed'));
    setBusy(true);
    setError(undefined);
    try {
      const { token } = await createSession({ baseUrl: apiBaseUrl }, phone, pin);
      await signIn(token);
      router.replace('/');
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'unknown';
      setError(errorText(code === 'rate_limited' ? 'too_many_attempts' : code));
      setBusy(false);
    }
  }

  async function resend() {
    setError(undefined);
    try {
      await requestPin({ baseUrl: apiBaseUrl }, phone);
      startPin(phone);
      setWait(PIN_RESEND_WAIT_SECONDS);
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'unknown';
      const left = (e as { details?: { retry_after_seconds?: number } }).details?.retry_after_seconds;
      if (code === 'rate_limited' && left) setWait(left);
      setError(errorText(code === 'rate_limited' ? 'pin_resend_too_soon' : code));
    }
  }

  return (
    <Screen scroll>
      <Title>{en.signIn.pinTitle}</Title>
      <Body>{en.signIn.pinBody}</Body>
      <Field
        label={en.signIn.pinLabel}
        value={pin}
        onChangeText={(text) => setPin(text.replace(/\D/g, '').slice(0, PIN_LENGTH))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={PIN_LENGTH}
        error={error}
      />
      <ErrorText>{error}</ErrorText>
      {busy && <LoadingState label={en.signIn.verifying} rows={1} />}
      <Button action="write" label={busy ? en.signIn.verifying : en.signIn.verify} onPress={verify} disabled={busy} />
      <Button action="write"
        quiet
        label={wait > 0 ? en.signIn.resendIn.replace('{seconds}', String(wait)) : en.signIn.resend}
        onPress={resend}
        disabled={wait > 0 || busy}
      />
    </Screen>
  );
}
