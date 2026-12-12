'use client';

import { ApiError, getCancellationQuote } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { cancellationQuoteErrorText, en } from '@jeeker/i18n';
import { cancellationSummary, formatMoney, type BookingCancellationQuoteResponse } from '@jeeker/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.cancellationQuote;
type Result = BookingCancellationQuoteResponse | { error: string };

function QuoteRead({ id, token }: { id: string; token: string | null | undefined }) {
  const [result, setResult] = useState<Result>();
  const [attempt, setAttempt] = useState(0);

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

  return (
    <Screen>
      <Link className="jk-btn" href={`/bookings/${id}`} style={{
        ...text(type.button), alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center',
        minHeight: size.touchMin, color: c('link'),
      }}>{en.bookings.backToBooking}</Link>
      <Title>{t.title}</Title>
      {error ? <ErrorText>{cancellationQuoteErrorText(error)}</ErrorText> : quote ? (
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
        </>
      ) : <div role="status"><Body>{t.loading}</Body></div>}
      {retry && <Button label={en.bookings.retry} onClick={() => { setResult(undefined); setAttempt(attempt + 1); }} />}
    </Screen>
  );
}

export function CancellationQuotePage() {
  const { id } = useParams<{ id: string }>();
  const { token } = useSession();
  return <QuoteRead key={`${id}:${token}`} id={id} token={token} />;
}
