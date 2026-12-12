import { ApiError, getCancellationQuote } from '@jeeker/api-client';
import { space } from '@jeeker/design-tokens';
import { cancellationQuoteErrorText, en } from '@jeeker/i18n';
import { cancellationSummary, formatMoney, type BookingCancellationQuoteResponse } from '@jeeker/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, Title } from './signin/ui';

const t = en.cancellationQuote;
type Result = BookingCancellationQuoteResponse | { error: string };

function QuoteRead({ id, token }: { id: string; token: string | null | undefined }) {
  const router = useRouter();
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
    <Screen scroll>
      <View style={{ alignSelf: 'flex-start' }}>
        <Button quiet label={en.bookings.backToBooking}
          onPress={() => router.dismissTo({ pathname: '/bookings/[id]', params: { id } })} />
      </View>
      <Title>{t.title}</Title>
      {error ? <ErrorText>{cancellationQuoteErrorText(error)}</ErrorText> : quote ? (
        <>
          <Body>{cancellationSummary(t.bands[quote.band])}</Body>
          <View style={{ gap: space[2] }}>
            {([
              [worker ? t.clientRefund : t.yourRefund, quote.refund_cents],
              [worker ? t.yourShare : t.workerShare, quote.worker_cents],
              [t.platformShare, quote.platform_cents],
            ] as const).map(([label, cents]) => (
              <View key={label} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space[2] }}>
                <Body>{label}</Body>
                <Body secondary={false}>{formatMoney(cents, quote.currency)}</Body>
              </View>
            ))}
          </View>
        </>
      ) : <View accessibilityLiveRegion="polite"><Body>{t.loading}</Body></View>}
      {retry && <Button label={en.bookings.retry} onPress={() => { setResult(undefined); setAttempt(attempt + 1); }} />}
    </Screen>
  );
}

export function CancellationQuotePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token } = useSession();
  return <QuoteRead key={`${id}:${token}`} id={id} token={token} />;
}
