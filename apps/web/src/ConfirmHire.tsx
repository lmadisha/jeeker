'use client';

import { ApiError, getHirePreview, hireApplication, newIdempotencyKey } from '@jeeker/api-client';
import { fontFamily, size, space, type } from '@jeeker/design-tokens';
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
import { useEffect, useRef, useState, type ReactNode } from 'react';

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
  title,
  back,
  preview,
  onHire,
  onCheckout,
  onPhoneRequired,
}: {
  title: ReactNode;
  back: ReactNode;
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
  const errorBlock = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorBlock.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);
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
  const total = formatMoney(price_cents + fee, currency);
  const amounts = (
    <dl style={{ ...text(type.bodyLg), margin: 0, display: 'grid', gap: space[2], fontVariantNumeric: 'tabular-nums' }}>
      {[
        [t.price, formatMoney(price_cents, currency)],
        [t.fee.replace('{rate}', String(FEE_RATE_BPS / 100)), formatMoney(fee, currency)],
        [t.total, total],
      ].map(([label, amount]) => (
        <div key={label} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: space[2] }}>
          <dt>{label}</dt>
          <dd style={{ ...(label === t.total && { ...text(type.display), fontFamily: fontFamily.displayWeb }), margin: 0, marginInlineStart: 'auto' }}>{amount}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <Screen
      summary={amounts}
      action={(!error || retry) && (
        <Button action="write"
          label={sending ? t.openingCheckout : retry ? en.applicants.retry : t.pay.replace('{amount}', total)}
          disabled={sending}
          onClick={() => void send()}
        />
      )}
    >
      {title}
      <div style={{ display: 'flex', alignItems: 'center', gap: space[2] }}>
        <ApplicantAvatar photoUrl={worker.photo_url} name={name} />
        <Body>{name}</Body>
      </div>
      <div className="jk-no-column">{amounts}</div>
      <Body>{cancellationSummary(t.cancellation)}</Body>
      {sending && <LoadingState label={t.openingCheckout} rows={1} />}
      {error && (
        <div ref={errorBlock}>
          {error === 'email_unverified'
            ? <RequestState error={{ code: error, details: { party: workerEmail ? 'worker' : undefined } }} />
            : error === 'phone_required' && workerEmail ? <ErrorText>{en.signIn.workerPhoneRequired}</ErrorText>
            : error === 'id_not_verified' ? <NotVerified /> : <ErrorText>{hireError(error)}</ErrorText>}
        </div>
      )}
      {back}
    </Screen>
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

  const title = <Title>{t.title}</Title>;
  const back = (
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
  );

  if (!error && token && typeof result === 'object') {
    return (
      <ConfirmHire
        title={title}
        back={back}
        preview={result}
        onPhoneRequired={() => router.push('/add-phone')}
        onHire={(key) =>
          hireApplication({ baseUrl: apiBaseUrl, getToken: () => token }, applicationId, key)
        }
        onCheckout={(url) => window.location.assign(url)}
      />
    );
  }

  return (
    <Screen>
      {title}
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
      ) : result === undefined && <LoadingState label={t.loading} />}
      {back}
    </Screen>
  );
}
