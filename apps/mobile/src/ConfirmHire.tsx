import { ApiError, getHirePreview, hireApplication, newIdempotencyKey } from '@jeeker/api-client';
import { space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import {
  feeCents,
  FEE_RATE_BPS,
  formatMoney,
  type HireApplicationResponse,
  type HirePreview,
  cancellationSummary,
} from '@jeeker/shared';
import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';

import { Back } from './components/Back';
import { LoadingState, RequestState } from './components/ScreenState';
import { ApplicantAvatar } from './Applicants';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { NotVerified } from './NotVerified';
import { Body, Button, ErrorText, Screen, Title, useTheme } from './signin/ui';

const t = en.confirmHire;
const blocked = ['not_found', 'permission_denied', 'id_not_verified', 'forbidden', 'invalid_state', 'blocked'];

function hireError(code: string) {
  if (code === 'invalid_state') return t.conflict;
  if (code === 'not_found') return t.missing;
  if (code === 'permission_denied') return en.applicants.notAllowed;
  return errorText(code);
}

function ConfirmHire({
  title,
  preview,
  onHire,
}: {
  title: ReactNode;
  preview: HirePreview;
  onHire: (key: string) => Promise<HireApplicationResponse>;
}) {
  const router = useRouter();
  const { colours } = useTheme();
  const [key] = useState(newIdempotencyKey);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const [workerEmail, setWorkerEmail] = useState(false);
  const inFlight = useRef(false);
  const { worker, price_cents, currency } = preview;
  const name = worker.first_name ?? en.applicants.fallbackName;
  const fee = feeCents(price_cents);

  async function send() {
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError(undefined);
    try {
      const { booking, checkout_url } = await onHire(key);
      router.replace({ pathname: '/bookings/[id]/payment', params: { id: booking.id } });
      await WebBrowser.openAuthSessionAsync(checkout_url, Linking.createURL(`bookings/${booking.id}/payment`));
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'phone_required' && failure.details?.party !== 'worker') {
        router.push('/add-phone');
        return;
      }
      setWorkerEmail(failure instanceof ApiError && failure.details?.party === 'worker');
      setError(failure instanceof ApiError ? failure.code : 'unknown');
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  const retry = error && !workerEmail && !blocked.includes(error) && error !== 'payment_provider_unavailable';
  const total = formatMoney(price_cents + fee, currency);
  const amounts = [
    [t.price, formatMoney(price_cents, currency)],
    [t.fee.replace('{rate}', String(FEE_RATE_BPS / 100)), formatMoney(fee, currency)],
    [t.total, total],
  ] as const;
  return (
    <Screen
      toEnd={!!error}
      action={!error || retry ? (
        <Button action="write"
          label={sending ? t.openingCheckout : retry ? en.applicants.retry : t.pay.replace('{amount}', total)}
          disabled={sending}
          onPress={() => void send()}
        />
      ) : null}
    >
      {title}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] }}>
        <ApplicantAvatar photoUrl={worker.photo_url} name={name} />
        <View style={{ flexShrink: 1 }}>
          <Body>{name}</Body>
        </View>
      </View>
      {amounts.map(([label, amount]) => (
        <View
          key={label}
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: space[2],
          }}
        >
          <Body>{label}</Body>
          {label === t.total
            ? <Text style={{ ...type.display, fontVariant: ['tabular-nums'], color: colours.text, marginStart: 'auto' }}>{amount}</Text>
            : <Body>{amount}</Body>}
        </View>
      ))}
      <Body>{cancellationSummary(t.cancellation)}</Body>
      {sending && <LoadingState label={t.openingCheckout} rows={1} />}
      {error === 'email_unverified'
        ? <RequestState error={{ code: error, details: { party: workerEmail ? 'worker' : undefined } }} />
        : error === 'phone_required' && workerEmail ? <ErrorText>{en.signIn.workerPhoneRequired}</ErrorText>
        : error && (error === 'id_not_verified' ? <NotVerified /> : <ErrorText>{hireError(error)}</ErrorText>)}
      <Back />
    </Screen>
  );
}

export default function ConfirmHirePage() {
  const { token } = useSession();
  const { id, applicationId } = useLocalSearchParams<{ id: string; applicationId: string }>();
  return (
    <HirePage
      key={`${id}:${applicationId}:${token}`}
      id={id}
      applicationId={applicationId}
      token={token}
    />
  );
}

function HirePage({
  id,
  applicationId,
  token,
}: {
  id: string;
  applicationId: string;
  token: string | null | undefined;
}) {
  const [result, setResult] = useState<HirePreview | string>();
  const [attempt, setAttempt] = useState(0);
  const error =
    token === null ? 'unauthenticated' : typeof result === 'string' ? result : undefined;

  useEffect(() => {
    if (!token) return;
    let active = true;
    getHirePreview({ baseUrl: apiBaseUrl, getToken: () => token }, id, applicationId).then(
      (preview) => {
        if (active) setResult(preview);
      },
      (failure: unknown) => {
        if (active) setResult(failure instanceof ApiError ? failure.code : 'unknown');
      },
    );
    return () => {
      active = false;
    };
  }, [id, applicationId, token, attempt]);

  const title = <Title>{t.title}</Title>;

  if (!error && token && typeof result === 'object') {
    return (
      <ConfirmHire
        title={title}
        preview={result}
        onHire={(key) =>
          hireApplication({ baseUrl: apiBaseUrl, getToken: () => token }, applicationId, key, 'app')
        }
      />
    );
  }

  return (
    <Screen scroll>
      {title}
      {error ? (
        <>
          {error === 'id_not_verified' ? <NotVerified /> : <ErrorText>{hireError(error)}</ErrorText>}
          {token && !blocked.includes(error) && (
            <Button
              label={en.applicants.retry}
              onPress={() => {
                setResult(undefined);
                setAttempt((previous) => previous + 1);
              }}
            />
          )}
        </>
      ) : result === undefined && <LoadingState label={t.loading} />}
      <Back />
    </Screen>
  );
}
