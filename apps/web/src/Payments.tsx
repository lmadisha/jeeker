'use client';

import { ApiError, getPaymentReceipt, listPayments } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { formatJobStart, formatMoney, type PaymentItem, type PaymentReceipt } from '@jeeker/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.payments;
const code = (e: unknown) => (e instanceof ApiError ? e.code : 'unknown');
const kindText = (kind: PaymentItem['kind']) => (kind === 'charge' ? t.charge : t.refund);
const linkStyle = {
  ...text(type.button), minHeight: size.touchMin, display: 'inline-flex', alignItems: 'center', color: c('link'),
} as const;

function Badge({ kind }: { kind: PaymentItem['kind'] }) {
  const charge = kind === 'charge';
  return (
    <span style={{
      ...text(type.caption), borderRadius: radius.full, paddingInline: space[2], alignSelf: 'start',
      border: `1px solid ${c('border')}`, color: charge ? c('text') : c('link'),
    }}>{kindText(kind)}</span>
  );
}

export function PaymentsView({ payments, error, onRetry }: { payments?: PaymentItem[]; error?: string; onRetry?: () => void }) {
  return (
    <Screen>
      <Link href="/bookings" className="jk-btn" style={{ ...linkStyle, alignSelf: 'flex-start' }}>{en.bookings.title}</Link>
      <Title>{t.title}</Title>
      {!payments && !error && <div role="status"><Body>{t.loading}</Body></div>}
      {error && <>
        <ErrorText>{error === 'network_error' ? t.offline : t.error}</ErrorText>
        {onRetry && <Button quiet label={t.retry} onClick={onRetry} />}
      </>}
      {payments?.length === 0 && <><Body>{t.empty}</Body><Body>{t.emptyHint}</Body></>}
      {!!payments?.length && <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {payments.map((p) => (
          <li key={p.id} style={{ borderBottom: `1px solid ${c('border')}` }}>
            <Link href={`/payments/${p.id}`} className="jk-btn" aria-label={`${t.openReceipt}: ${t.item
              .replace('{kind}', kindText(p.kind)).replace('{amount}', formatMoney(p.amountCents, p.currency))
              .replace('{job}', p.jobTitle ?? t.unknownJob)}`} style={{
              minHeight: size.touchMin, paddingBlock: space[3], display: 'grid', gap: space[1], color: c('text'), textDecoration: 'none',
            }}>
              <span style={{ display: 'flex', justifyContent: 'space-between', gap: space[3] }}>
                <Badge kind={p.kind} />
                <strong style={{ ...text(type.title3) }}>{formatMoney(p.amountCents, p.currency)}</strong>
              </span>
              <span style={{ ...text(type.bodyLg), overflowWrap: 'anywhere' }}>{p.jobTitle ?? t.unknownJob}</span>
              <time dateTime={p.createdAt} style={{ ...text(type.caption), color: c('textSecondary') }}>{formatJobStart(p.createdAt)}</time>
            </Link>
          </li>
        ))}
      </ul>}
    </Screen>
  );
}

export function ReceiptView({ receipt, error, onRetry, onPrint }: {
  receipt?: PaymentReceipt; error?: string; onRetry?: () => void; onPrint?: () => void;
}) {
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
    <Screen>
      <style>{'@media print { .jk-no-print { display: none !important; } }'}</style>
      <Link href="/payments" className="jk-btn jk-no-print" style={{ ...linkStyle, alignSelf: 'flex-start' }}>{t.back}</Link>
      <Title>{t.receipt}</Title>
      {!receipt && !error && <div role="status"><Body>{t.loadingReceipt}</Body></div>}
      {error && <>
        <ErrorText>{error === 'network_error' ? t.offline : error === 'not_found' ? t.receiptMissing : t.receiptError}</ErrorText>
        {onRetry && error !== 'not_found' && <span className="jk-no-print"><Button quiet label={t.retry} onClick={onRetry} /></span>}
      </>}
      {receipt && <>
        <Badge kind={receipt.kind} />
        <dl style={{ margin: 0, display: 'grid', gap: space[3] }}>
          {rows.map(([label, value]) => (
            <div key={label} style={{ display: 'grid', gap: space[1] }}>
              <dt style={{ ...text(type.caption), color: c('textSecondary') }}>{label}</dt>
              <dd style={{ ...text(type.bodyLg), margin: 0, overflowWrap: 'anywhere' }}>{value}</dd>
            </div>
          ))}
        </dl>
        <span className="jk-no-print"><Button label={t.print} onClick={onPrint} /></span>
      </>}
    </Screen>
  );
}

function usePaymentRead<T>(read: (client: { baseUrl: string; getToken: () => string }) => Promise<T>, key: string) {
  const { token } = useSession();
  const [result, setResult] = useState<{ value?: T; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token) return;
    let active = true;
    setResult(undefined);
    read({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      (value) => active && setResult({ value }),
      (e) => active && setResult({ error: code(e) }),
    );
    return () => { active = false; };
    // `read` is rebuilt on every render; `key` names what it reads.
  }, [token, key, attempt]);
  return { result, error: token === null ? 'unauthenticated' : result?.error, retry: token ? () => setAttempt((n) => n + 1) : undefined };
}

export function PaymentsPage() {
  const { result, error, retry } = usePaymentRead((client) => listPayments(client), 'list');
  return <PaymentsView payments={result?.value} error={error} onRetry={retry} />;
}

export function PaymentReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const { result, error, retry } = usePaymentRead((client) => getPaymentReceipt(client, id), id);
  return <ReceiptView receipt={result?.value} error={error} onRetry={retry} onPrint={() => window.print()} />;
}
