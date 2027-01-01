'use client';

import { createSession, keyPerRequest, me, requestPin, type SocialProof } from '@jeeker/api-client';
import { codeLimitText, en, errorText, resendWaitText } from '@jeeker/i18n';
import { PIN_LENGTH, PIN_RESEND_WAIT_SECONDS } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';

import { LoadingState } from '../components/ScreenState';
import { apiBaseUrl } from '../config';
import { useSession } from '../session';
import AddGoogle from './AddGoogle';
import { Body, Button, ErrorText, Field, Screen, Title } from './ui';

/** S-03 */
export default function Pin({ onPhoneVerified, confirm, onBack }: {
  onPhoneVerified?: () => void;
  /** The signed-in person proves again who they are. `onToken` gets the new session in place of signing in with it. */
  confirm?: { stillMine: () => Promise<boolean>; onToken: (token: string) => void };
  onBack?: () => void;
} = {}) {
  const router = useRouter();
  const { phone, pinMethod, phoneChannel, resendWait, signIn, startPin, socialTicket, token: sessionToken } = useSession();
  const email = !onPhoneVerified && pinMethod === 'email';
  const identity = email ? { email: phone } : phone;
  const client = { baseUrl: apiBaseUrl, getToken: () => sessionToken ?? null };
  const [pin, setPin] = useState('');
  const [keyFor] = useState(keyPerRequest);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [wait, setWait] = useState(resendWait);
  const [askGoogle, setAskGoogle] = useState<{ token: string; ticket: SocialProof }>();

  useEffect(() => {
    if (wait <= 0) return;
    // By the clock: timers stop while the app is in the background, and a wait can last ten minutes.
    const end = Date.now() + wait * 1000;
    const timer = setTimeout(() => setWait(Math.max(0, Math.min(wait - 1, Math.ceil((end - Date.now()) / 1000)))), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  // The number lives in memory only, so a reload on this page goes back to S-02.
  useEffect(() => {
    if (!phone) router.replace('/phone');
  }, [phone, router]);
  if (!phone) return null;
  if (askGoogle) return <AddGoogle {...askGoogle} />;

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
      // For a number or address that the account has lost since, the code would open a new account.
      if (confirm && !await confirm.stillMine()) return;
      const { token } = await createSession(client, identity, pin, keyFor(identity, pin));
      if (confirm) return confirm.onToken(token);
      if (socialTicket) return setAskGoogle({ token, ticket: socialTicket });
      signIn(token);
      router.replace('/');
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'unknown';
      const details = (e as { details?: { reason?: string; retry_after_seconds?: number } }).details;
      if (details?.reason === 'new_pin_required' && details.retry_after_seconds) setWait(details.retry_after_seconds);
      setError(codeLimitText(e, email) ?? (email && code === 'invalid_pin' ? en.signIn.emailCodeInvalid : errorText(code)));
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
      const details = (e as { details?: { reason?: string; retry_after_seconds?: number } }).details;
      const limit = codeLimitText(e, email);
      if (code === 'rate_limited' && details?.retry_after_seconds && (!limit || details.reason === 'new_pin_required')) {
        setWait(details.retry_after_seconds);
      }
      const tooSoon = code === 'rate_limited' && !!details?.retry_after_seconds;
      setError(limit ?? (email && tooSoon ? en.signIn.emailCodeResendTooSoon
        : !email && code === 'sign_in_unavailable'
          ? (phoneChannel === 'sms' ? en.signIn.smsUnavailable : en.signIn.whatsAppUnavailable).replace('{seconds}', String(PIN_RESEND_WAIT_SECONDS))
          : errorText(tooSoon ? 'pin_resend_too_soon' : code)));
    } finally {
      setSending(false);
    }
  }

  return (
    <Screen>
      <form onSubmit={verify} style={{ display: 'contents' }}>
        <Title focus={!!confirm}>{email ? en.signIn.emailCodeTitle : en.signIn.pinTitle}</Title>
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
            ? resendWaitText(wait, email)
            : email ? en.signIn.emailCodeResend : en.signIn.resend}
          onClick={resend}
          disabled={wait > 0 || busy || sending}
        />
      </form>
      {onBack && <Button quiet label={en.push.back} onClick={onBack} disabled={busy || sending} />}
    </Screen>
  );
}
