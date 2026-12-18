'use client';

import { ApiError, getHirePreview, hireApplication, newIdempotencyKey } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import {
  feeCents,
  FEE_RATE_BPS,
  formatMoney,
  type HirePreview,
  cancellationSummary,
} from '@jeeker/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { LoadingState, RequestState } from './components/ScreenState';
import { ApplicantAvatar } from './Applicants';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { NotVerified } from './NotVerified';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.confirmHire;
const blocked = ['not_found', 'permission_denied', 'id_not_verified', 'forbidden', 'invalid_state', 'blocked'];

function hireError(code: string) {
  if (code === 'invalid_state') return t.conflict;
  if (code === 'not_found') return t.missing;
  if (code === 'permission_denied') return en.applicants.notAllowed;
  return errorText(code);
}

export function ConfirmHire({
  preview,
  onHire,
  onCheckout,
  onPhoneRequired,
}: {
  preview: HirePreview;
  onPhoneRequired?: () => void;
  onHire: (key: string) => Promise<{ checkout_url: string }>;
  onCheckout: (url: string) => void | Promise<void>;
}) {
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
      const { checkout_url } = await onHire(key);
      await onCheckout(checkout_url);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'phone_required' && failure.details?.party !== 'worker'
        && onPhoneRequired) {
        onPhoneRequired();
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
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: space[2] }}>
        <ApplicantAvatar photoUrl={worker.photo_url} name={name} />
        <Body>{name}</Body>
      </div>
      <dl
        style={{
          ...text(type.bodyLg),
          margin: 0,
          display: 'grid',
          gridTemplateColumns: '1fr auto',
          gap: space[2],
        }}
      >
        <dt>{t.price}</dt>
        <dd style={{ margin: 0 }}>{formatMoney(price_cents, currency)}</dd>
        <dt>{t.fee.replace('{rate}', String(FEE_RATE_BPS / 100))}</dt>
        <dd style={{ margin: 0 }}>{formatMoney(fee, currency)}</dd>
        <dt>{t.total}</dt>
        <dd style={{ margin: 0 }}>{formatMoney(price_cents + fee, currency)}</dd>
      </dl>
      <Body>{cancellationSummary(t.cancellation)}</Body>
      {sending && <LoadingState label={t.openingCheckout} rows={1} />}
      {error === 'email_unverified'
        ? <RequestState error={{ code: error, details: { party: workerEmail ? 'worker' : undefined } }} />
        : error === 'phone_required' && workerEmail ? <ErrorText>{en.signIn.workerPhoneRequired}</ErrorText>
        : error && (error === 'id_not_verified' ? <NotVerified /> : <ErrorText>{hireError(error)}</ErrorText>)}
      {(!error || retry) && (
        <Button action="write"
          label={sending ? t.openingCheckout : retry ? en.applicants.retry : t.pay}
          disabled={sending}
          onClick={() => void send()}
        />
      )}
    </>
  );
}

export default function ConfirmHirePage() {
  const { token } = useSession();
  const { id, applicationId } = useParams<{ id: string; applicationId: string }>();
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
  const router = useRouter();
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

  return (
    <Screen>
      <Title>{t.title}</Title>
      {error ? (
        <>
          {error === 'id_not_verified' ? <NotVerified /> : <ErrorText>{hireError(error)}</ErrorText>}
          {token && !blocked.includes(error) && (
            <Button
              label={en.applicants.retry}
              onClick={() => {
                setResult(undefined);
                setAttempt((previous) => previous + 1);
              }}
            />
          )}
        </>
      ) : result === undefined ? (
        <LoadingState label={t.loading} />
      ) : (
        token &&
        typeof result !== 'string' && (
          <ConfirmHire
            preview={result}
            onPhoneRequired={() => router.push('/add-phone')}
            onHire={(key) =>
              hireApplication({ baseUrl: apiBaseUrl, getToken: () => token }, applicationId, key)
            }
            onCheckout={(url) => window.location.assign(url)}
          />
        )
      )}
      <Link
        href={`/jobs/${id}/applicants`}
        className="jk-btn"
        style={{
          ...text(type.button),
          display: 'grid',
          placeItems: 'center',
          minHeight: size.touchMin,
          color: c('link'),
        }}
      >
        {t.back}
      </Link>
    </Screen>
  );
}
