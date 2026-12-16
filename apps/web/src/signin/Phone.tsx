'use client';

import { requestPin } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { DEFAULT_PHONE_COUNTRY, PHONE_COUNTRIES, detectCountry, formatNational, toE164 } from '@jeeker/shared';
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
export default function Phone() {
  const router = useRouter();
  const { startPin } = useSession();
  const [country, setCountry] = useState<(typeof PHONE_COUNTRIES)[number]['country']>(DEFAULT_PHONE_COUNTRY);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  function changeNumber(input: string) {
    const detected = detectCountry(input);
    if (detected) setCountry(detected.country);
    setValue(detected?.nationalNumber ?? formatNational(country, input));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const phone = toE164(country, value);
    if (!phone) return setError(errorText('validation_failed'));
    setBusy(true);
    setError(undefined);
    try {
      await requestPin({ baseUrl: apiBaseUrl }, phone);
      startPin(phone);
      router.push('/pin');
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'unknown';
      const wait = (e as { details?: { retry_after_seconds?: number } }).details?.retry_after_seconds;
      if (code === 'rate_limited' && wait) {
        // A PIN was sent a moment ago: go on to the PIN screen and count down the rest.
        startPin(phone, wait);
        router.push('/pin');
      } else setError(errorText(code === 'rate_limited' ? 'pin_resend_too_soon' : code));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <form onSubmit={submit} style={{ display: 'contents' }}>
        <Title>{t.phoneTitle}</Title>
        <Body>{t.phoneBody}</Body>
        <Field
          label={t.phoneLabel}
          prefix={<Select inline label={t.countryCodeLabel} searchable={t.countrySearch}
            options={countryOptions} value={country} onChange={(next) => {
              const selected = countryOptions.find((option) => option.value === next);
              if (!selected) return;
              setCountry(selected.value);
              setValue(formatNational(selected.value, value));
            }} />}
          value={value}
          onChange={(e) => changeNumber(e.target.value)}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          error={!!error}
        />
        <Body>{t.phoneHint}</Body>
        <ErrorText>{error}</ErrorText>
        {busy && <LoadingState label={t.sending} rows={1} />}
        <Button action="write" submit label={busy ? t.sending : t.sendPin} disabled={busy} />
      </form>
    </Screen>
  );
}
