import { ApiError, getPaymentReceipt, listPayments } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { formatJobStart, formatMoney, type PaymentItem, type PaymentReceipt } from '@jeeker/shared';
import { Link, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { LoadingState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Screen, Title, useTheme } from './signin/ui';

const t = en.payments;
const code = (e: unknown) => (e instanceof ApiError ? e : 'unknown');
const kindText = (kind: PaymentItem['kind']) => (kind === 'charge' ? t.charge : t.refund);

/** Returns to the Payments tab, which is below the receipt. */
function BackLink() {
  const { colours } = useTheme();
  return (
    <Link href="/payments" dismissTo asChild>
      <Pressable accessibilityRole="link" style={{ minHeight: size.touchMin, justifyContent: 'center', alignSelf: 'flex-start' }}>
        <Text style={{ ...type.button, color: colours.link }}>{t.back}</Text>
      </Pressable>
    </Link>
  );
}

function Badge({ kind }: { kind: PaymentItem['kind'] }) {
  const { colours } = useTheme();
  return (
    <View style={{ alignSelf: 'flex-start', borderRadius: radius.full, paddingHorizontal: space[2], borderWidth: 1, borderColor: colours.border }}>
      <Text style={{ ...type.caption, color: kind === 'charge' ? colours.text : colours.link }}>{kindText(kind)}</Text>
    </View>
  );
}

export function PaymentsView({ payments, error, onRetry }: { payments?: PaymentItem[]; error?: string | ApiError; onRetry?: () => void }) {
  const { colours } = useTheme();
  return (
    <Screen tab>
      <FlatList data={payments} keyExtractor={(p) => p.id}
        contentContainerStyle={{ paddingBottom: size.screenMargin }}
        // The title scrolls along: at the largest text size it would leave the list hardly any room.
        ListHeaderComponent={<View style={{ gap: space[4], paddingBottom: space[4] }}>
          <Title>{t.title}</Title>
          {!payments && !error && <LoadingState label={t.loading} />}
          {error && <RequestState error={error} fallback={t.error} retry={onRetry} />}
        </View>}
        ListEmptyComponent={payments && <><Body>{t.empty}</Body><Body>{t.emptyHint}</Body></>}
        renderItem={({ item: p }) => (
          <Link href={{ pathname: '/payments/[id]', params: { id: p.id } }} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={`${t.openReceipt}: ${t.item
              .replace('{kind}', kindText(p.kind)).replace('{amount}', formatMoney(p.amountCents, p.currency))
              .replace('{job}', p.jobTitle ?? t.unknownJob)}`} style={{
              minHeight: size.touchMin, paddingVertical: space[3], gap: space[1], borderBottomWidth: 1, borderColor: colours.border,
            }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space[3] }}>
                <Badge kind={p.kind} />
                <Text style={{ ...type.title3, fontVariant: ['tabular-nums'], color: colours.text }}>{formatMoney(p.amountCents, p.currency)}</Text>
              </View>
              <Text style={{ ...type.bodyLg, color: colours.text }}>{p.jobTitle ?? t.unknownJob}</Text>
              <Text style={{ ...type.caption, color: colours.textSecondary }}>{formatJobStart(p.createdAt)}</Text>
            </Pressable>
          </Link>
        )}
      />
    </Screen>
  );
}

export function ReceiptView({ receipt, error, onRetry }: { receipt?: PaymentReceipt; error?: string | ApiError; onRetry?: () => void }) {
  const { colours } = useTheme();
  const rows: [string, string][] = receipt ? [
    [t.receiptNumber, receipt.receiptNumber],
    [t.date, formatJobStart(receipt.date)],
    [t.job, receipt.jobTitle ?? t.unknownJob],
    ...(receipt.workerFirstName ? [[t.worker, receipt.workerFirstName] as [string, string]] : []),
    [t.booking, receipt.bookingId],
    ...(receipt.serviceFeeCents !== undefined ? [[t.serviceFee, formatMoney(receipt.serviceFeeCents, receipt.currency)] as [string, string]] : []),
    [receipt.kind === 'charge' ? t.amountPaid : t.amountRefunded, formatMoney(receipt.amountCents, receipt.currency)],
  ] : [];
  return (
    <Screen scroll>
      <BackLink />
      <Title>{t.receipt}</Title>
      {!receipt && !error && <LoadingState label={t.loadingReceipt} />}
      {error && <RequestState error={error} fallback={error === 'not_found' ? t.receiptMissing : t.receiptError} retry={onRetry} />}
      {receipt && <>
        <Badge kind={receipt.kind} />
        {rows.map(([label, value]) => (
          <View key={label} style={{ gap: space[1] }}>
            <Text style={{ ...type.caption, color: colours.textSecondary }}>{label}</Text>
            <Text style={{ ...type.bodyLg, color: colours.text }}>{value}</Text>
          </View>
        ))}
      </>}
    </Screen>
  );
}

function usePaymentRead<T>(read: (client: { baseUrl: string; getToken: () => string }) => Promise<T>, key: string) {
  const { token } = useSession();
  const [result, setResult] = useState<{ value?: T; error?: string | ApiError }>();
  const [attempt, setAttempt] = useState(0);
  const focused = useIsFocused();
  useEffect(() => {
    if (!token || !focused) return;
    let active = true;
    setResult(undefined);
    read({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      (value) => active && setResult({ value }),
      (e) => active && setResult({ error: code(e) }),
    );
    return () => { active = false; };
    // `read` is rebuilt on every render; `key` names what it reads.
  }, [token, key, attempt, focused]);
  return { result, error: token === null ? 'unauthenticated' : result?.error, retry: token ? () => setAttempt((n) => n + 1) : undefined };
}

export function PaymentsPage() {
  const { result, error, retry } = usePaymentRead((client) => listPayments(client), 'list');
  return <PaymentsView payments={result?.value} error={error} onRetry={retry} />;
}

export function PaymentReceiptPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { result, error, retry } = usePaymentRead((client) => getPaymentReceipt(client, id), id);
  return <ReceiptView receipt={result?.value} error={error} onRetry={retry} />;
}
