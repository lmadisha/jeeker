'use client';

import { me, requestPin } from '@jeeker/api-client';
import { codeLimitText, en, errorText } from '@jeeker/i18n';
import { DEFAULT_PHONE_COUNTRY, PIN_RESEND_WAIT_SECONDS, PHONE_COUNTRIES, detectCountry, formatNational, normaliseEmail, toE164, type PhoneChannel } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { LoadingState } from '../components/ScreenState';
import { Select } from '../components/Select';
import { apiBaseUrl } from '../config';
import { useSession } from '../session';
import { Body, Button, ErrorText, Field, Screen, Title } from './ui';

const t = en.signIn;
const countryOptions = PHONE_COUNTRIES.map(({ country, dialCode }) => ({
  value: country,
  name: en.countries[country],
  label: `${en.countries[country]} (${dialCode})`,
  display: dialCode,
})).sort((a, b) => Number(b.value === DEFAULT_PHONE_COUNTRY) - Number(a.value === DEFAULT_PHONE_COUNTRY)
  || a.name.localeCompare(b.name, 'en'));

/** S-02 */
export default function Phone({ email = false, onPhoneCode, confirm, onBack }: {
  email?: boolean;
  onPhoneCode?: () => void;
  /** The signed-in person proves again who they are. The code goes to what the account has, so there is no field. */
  confirm?: { target: string; focus: boolean; onSent: () => void; useOther?: () => void };
  /** Not given during sign-in. */
  onBack?: () => void;
} = {}) {
  const router = useRouter();
  const { phone: sentTo, phoneChannel, startPin, token } = useSession();
  const [country, setCountry] = useState<(typeof PHONE_COUNTRIES)[number]['country']>(DEFAULT_PHONE_COUNTRY);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // A failed send still starts the resend wait, so a wait for that number means nothing was sent.
  const [failed, setFailed] = useState<string>();

  function changeNumber(input: string) {
    const detected = detectCountry(input);
    if (detected) setCountry(detected.country);
    setValue(detected?.nationalNumber ?? formatNational(country, input));
  }

  async function submit(channel: PhoneChannel) {
    if (busy) return;
    const target = confirm?.target ?? (email ? normaliseEmail(value) : toE164(country, value));
    if (!target) return setError(errorText('validation_failed'));
    setBusy(true);
    setError(undefined);
    try {
      if (onPhoneCode) await me.phone.request({ baseUrl: apiBaseUrl, getToken: () => token ?? null }, { phone: target, channel });
      else await requestPin({ baseUrl: apiBaseUrl }, email ? { email: target } : { phone: target, channel });
      codeSent(target, channel);
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'unknown';
      const wait = (e as { details?: { retry_after_seconds?: number } }).details?.retry_after_seconds;
      // A code limit sent nothing, so stay here whatever wait it names.
      const limit = codeLimitText(e, email);
      // An account-wide linking wait sends nothing, so only a number just sent to goes on.
      if (!limit && code === 'rate_limited' && wait && target !== failed && (!onPhoneCode || target === sentTo)) {
        // A PIN was sent a moment ago: go on to the PIN screen and count down the rest.
        codeSent(target, target === sentTo ? phoneChannel : channel, wait);
      } else {
        if (code === 'sign_in_unavailable') setFailed(target);
        setError(limit ?? (!email && code === 'sign_in_unavailable'
          ? (channel === 'sms' ? t.smsUnavailable : t.whatsAppUnavailable).replace('{seconds}', String(PIN_RESEND_WAIT_SECONDS))
          : errorText(code === 'rate_limited' && wait ? 'pin_resend_too_soon' : code)));
      }
    } finally {
      setBusy(false);
    }
  }

  function codeSent(target: string, channel: PhoneChannel, wait?: number) {
    if (email) startPin(target, wait, 'email');
    else startPin(target, wait, 'phone', channel);
    const next = onPhoneCode ?? confirm?.onSent;
    if (next) next();
    else router.push('/pin');
  }

  return (
    <Screen>
      <form onSubmit={(event: FormEvent) => { event.preventDefault(); void submit('sms'); }} style={{ display: 'contents' }}>
        <Title focus={confirm?.focus}>{confirm ? t.confirmTitle : email ? t.emailTitle : onPhoneCode ? t.addPhoneTitle : t.phoneTitle}</Title>
        <Body>{confirm ? t.confirmBody.replace('{target}', () => confirm.target)
          : email ? t.emailBody : onPhoneCode ? t.addPhoneBody : t.phoneBody}</Body>
        {!confirm && <Field
          label={email ? en.email.address : t.phoneLabel}
          prefix={!email && <Select inline label={t.countryCodeLabel} searchable={t.countrySearch}
            options={countryOptions} value={country} onChange={(next) => {
              const selected = countryOptions.find((option) => option.value === next);
              if (!selected) return;
              setCountry(selected.value);
              setValue(formatNational(selected.value, value));
            }} />}
          value={value}
          onChange={(e) => email ? setValue(e.target.value) : changeNumber(e.target.value)}
          type={email ? "email" : "tel"}
          inputMode={email ? "email" : "tel"}
          autoComplete={email ? "email" : "tel-national"}
          error={!!error}
        />}
        {!confirm && !email && <Body>{t.phoneHint}</Body>}
        <ErrorText>{error}</ErrorText>
        {busy && <LoadingState label={t.sending} rows={1} />}
        <Button action="write" submit label={email ? en.email.send : t.sendSms} disabled={busy} />
        {!email && <Button action="write" quiet label={t.sendWhatsApp} onClick={() => submit('whatsapp')} disabled={busy} />}
        {confirm?.useOther && <Button quiet label={email ? t.confirmByPhone : t.confirmByEmail} onClick={confirm.useOther} disabled={busy} />}
      </form>
      {onBack && <Button quiet label={en.push.back} onClick={onBack} />}
    </Screen>
  );
}
