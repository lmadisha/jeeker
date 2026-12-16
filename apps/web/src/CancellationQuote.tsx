'use client';

import { ApiError, cancelBooking, getCancellationQuote, newIdempotencyKey } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { cancelBookingErrorText, cancellationQuoteErrorText, en } from '@jeeker/i18n';
import { cancellationSummary, formatMoney, type BookingCancelResponse, type BookingCancellationQuoteResponse } from '@jeeker/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { LoadingState, RequestState, NotAllowedState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.cancellationQuote;
type Result = BookingCancellationQuoteResponse | { error: string };

function QuoteRead({ id, token }: { id: string; token: string | null | undefined }) {
  const [result, setResult] = useState<Result>();
  const [attempt, setAttempt] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<BookingCancelResponse['cancellation']>();
  const [failure, setFailure] = useState<string>();
  const [changed, setChanged] = useState(false);
  // One key per quote shown: a retry of the same quote cannot cancel twice, a new quote gets a new key.
  const [key, setKey] = useState(newIdempotencyKey);

  useEffect(() => {
    if (!token) return;
    let active = true;
    void getCancellationQuote({ baseUrl: apiBaseUrl, getToken: () => token }, id).then(
      (quote) => { if (active) setResult({ quote }); },
      (error: unknown) => {
        if (active) setResult({ error: error instanceof ApiError ? error.code : 'unknown' });
      },
    );
    return () => { active = false; };
  }, [id, token, attempt]);

  const error = token === null ? 'unauthenticated' : result && 'error' in result ? result.error : undefined;
  const retry = error && !['unauthenticated', 'permission_denied', 'not_found', 'not_cancellable'].includes(error);
  const quote = result && 'quote' in result ? result.quote : undefined;
  const worker = quote?.band === 'worker';

  function confirm() {
    if (!quote || sending) return;
    setSending(true);
    setFailure(undefined);
    cancelBooking({ baseUrl: apiBaseUrl, getToken: () => token ?? null }, id, quote.refund_cents, key).then(
      ({ cancellation }) => { setSending(false); setDone(cancellation); },
      (caught: unknown) => {
        setSending(false);
        const code = caught instanceof ApiError ? caught.code : 'unknown';
        const fresh = caught instanceof ApiError && code === 'quote_changed'
          ? (caught.details?.quote as BookingCancellationQuoteResponse['quote'] | undefined) : undefined;
        if (fresh) {
          setResult({ quote: fresh });
          setKey(newIdempotencyKey());
          setChanged(true);
          setConfirming(false);
        } else if (['unauthenticated', 'permission_denied', 'not_found', 'not_cancellable'].includes(code)) {
          setResult({ error: code });
        } else {
          setFailure(code);
        }
      },
    );
  }

  return (
    <Screen>
      <Link className="jk-btn" href={`/bookings/${id}`} style={{
        ...text(type.button), alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center',
        minHeight: size.touchMin, color: c('link'),
      }}>{en.bookings.backToBooking}</Link>
      <Title>{t.title}</Title>
      {error ? (['not_cancellable', 'permission_denied'].includes(error)
        ? <NotAllowedState message={cancellationQuoteErrorText(error)} href="/bookings" label={en.screenState.viewBookings} />
        : <RequestState error={error} fallback={cancellationQuoteErrorText(error)} />) : quote ? (
        <>
          <Body>{cancellationSummary(t.bands[quote.band])}</Body>
          <dl style={{ ...text(type.bodyLg), margin: 0, display: 'grid', gap: space[2] }}>
            {([
              [worker ? t.clientRefund : t.yourRefund, quote.refund_cents],
              [worker ? t.yourShare : t.workerShare, quote.worker_cents],
              [t.platformShare, quote.platform_cents],
            ] as const).map(([label, cents]) => (
              <div key={label} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: space[2] }}>
                <dt>{label}</dt>
                <dd style={{ margin: 0 }}>{formatMoney(cents, quote.currency)}</dd>
              </div>
            ))}
          </dl>
          {done ? (
            <div role="status"><Body>{(worker ? t.doneWorker : t.doneClient).replace('{amount}', formatMoney(done.refund_cents, done.currency))}</Body></div>
          ) : (
            <>
              {changed && <div role="status"><Body>{t.quoteChanged}</Body></div>}
              {confirming ? (
                <div role="group" aria-label={t.confirmTitle} style={{ display: 'grid', gap: space[3] }}>
                  <Body>{t.confirmTitle}</Body>
                  <Body>{(worker ? t.confirmWorker : t.confirmClient).replace('{amount}', formatMoney(quote.refund_cents, quote.currency))}</Body>
                  {sending && <LoadingState label={t.sending} rows={1} />}
                  <ErrorText>{failure && cancelBookingErrorText(failure)}</ErrorText>
                  <Button action="write" label={sending ? t.sending : t.confirmYes} disabled={sending} onClick={confirm} />
                  <Button quiet label={t.keep} disabled={sending} onClick={() => setConfirming(false)} />
                </div>
              ) : (
                <Button action="write" label={t.action} onClick={() => { setChanged(false); setConfirming(true); }} />
              )}
            </>
          )}
        </>
      ) : <LoadingState label={t.loading} />}
      {retry && <Button label={en.bookings.retry} onClick={() => { setResult(undefined); setAttempt(attempt + 1); }} />}
    </Screen>
  );
}

export function CancellationQuotePage() {
  const { id } = useParams<{ id: string }>();
  const { token } = useSession();
  return <QuoteRead key={`${id}:${token}`} id={id} token={token} />;
}
