'use client';

import { createSession, keyPerRequest, me, requestPin } from '@jeeker/api-client';
import { codeLimitText, en, errorText } from '@jeeker/i18n';
import { PIN_LENGTH, PIN_RESEND_WAIT_SECONDS } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';

import { LoadingState } from '../components/ScreenState';
import { apiBaseUrl } from '../config';
import { useSession } from '../session';
import { Body, Button, ErrorText, Field, Screen, Title } from './ui';

/** S-03 */
export default function Pin({ onPhoneVerified, onBack }: { onPhoneVerified?: () => void; onBack?: () => void } = {}) {
  const router = useRouter();
  const { phone, pinMethod, phoneChannel, resendWait, signIn, startPin, token: sessionToken } = useSession();
  const email = !onPhoneVerified && pinMethod === 'email';
  const identity = email ? { email: phone } : phone;
  const client = { baseUrl: apiBaseUrl, getToken: () => sessionToken ?? null };
  const [pin, setPin] = useState('');
  const [keyFor] = useState(keyPerRequest);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [wait, setWait] = useState(resendWait);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  // The number lives in memory only, so a reload on this page goes back to S-02.
  useEffect(() => {
    if (!phone) router.replace('/phone');
  }, [phone, router]);
  if (!phone) return null;

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (pin.length !== PIN_LENGTH) return setError(errorText('validation_failed'));
    setBusy(true);
    setError(undefined);
    try {
      if (onPhoneVerified) {
        await me.phone.verify(client, phone, pin, keyFor('phone', phone, pin));
        onPhoneVerified();
        return;
      }
      const { token } = await createSession(client, identity, pin, keyFor(identity, pin));
      signIn(token);
      router.replace('/');
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'unknown';
      setError(email && code === 'invalid_pin' ? en.signIn.emailCodeInvalid
        : email && code === 'rate_limited' ? en.email.newCodeRequired
        : errorText(code === 'rate_limited' ? 'too_many_attempts' : code));
      setBusy(false);
    }
  }

  async function resend() {
    if (sending || busy || wait > 0) return;
    setSending(true);
    setError(undefined);
    try {
      const target = { phone, channel: phoneChannel };
      if (onPhoneVerified) await me.phone.request(client, target);
      else await requestPin(client, email ? { email: phone } : target);
      startPin(phone, PIN_RESEND_WAIT_SECONDS, pinMethod, phoneChannel);
      setWait(PIN_RESEND_WAIT_SECONDS);
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'unknown';
      const left = (e as { details?: { retry_after_seconds?: number } }).details?.retry_after_seconds;
      // A code limit can be an hour away: say so instead of counting it down.
      const limit = codeLimitText(e);
      if (!limit && code === 'rate_limited' && left) setWait(left);
      setError(limit ?? (email && code === 'rate_limited' ? en.signIn.emailCodeResendTooSoon
        : !email && code === 'sign_in_unavailable'
          ? (phoneChannel === 'sms' ? en.signIn.smsUnavailable : en.signIn.whatsAppUnavailable).replace('{seconds}', String(PIN_RESEND_WAIT_SECONDS))
          : errorText(code === 'rate_limited' ? 'pin_resend_too_soon' : code)));
    } finally {
      setSending(false);
    }
  }

  return (
    <Screen>
      <form onSubmit={verify} style={{ display: 'contents' }}>
        <Title>{email ? en.signIn.emailCodeTitle : en.signIn.pinTitle}</Title>
        <Body>{email ? en.signIn.emailPinBody : en.signIn.pinBody}</Body>
        <Field
          label={email ? en.signIn.emailCodeLabel : en.signIn.pinLabel}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={PIN_LENGTH}
          error={!!error}
        />
        <ErrorText>{error}</ErrorText>
        {busy && <LoadingState label={en.signIn.verifying} rows={1} />}
        <Button action="write" submit label={busy ? en.signIn.verifying : en.signIn.verify} disabled={busy || sending} />
        <Button action="write"
          quiet
          label={sending ? en.signIn.sending : wait > 0
            ? (email ? en.signIn.emailCodeResendIn : en.signIn.resendIn).replace('{seconds}', String(wait))
            : email ? en.signIn.emailCodeResend : en.signIn.resend}
          onClick={resend}
          disabled={wait > 0 || busy || sending}
        />
      </form>
      {onBack && <Button quiet label={en.push.back} onClick={onBack} />}
    </Screen>
  );
}
