'use client';

import { ApiError, getEarnings } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { formatMoney, type EarningsResponse } from '@jeeker/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import PageLink from './components/PageLink';
import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, c, Screen, text, Title } from './signin/ui';

const t = en.earnings;

function Total({ label, cents, currency }: { label: string; cents: number; currency: string }) {
  return (
    <div style={{ flexGrow: 1, display: 'grid', gap: space[1] }}>
      <span style={{ ...text(type.label), color: c('textSecondary') }}>{label}</span>
      <strong style={{ ...text(type.title2), fontVariantNumeric: 'tabular-nums' }}>{formatMoney(cents, currency)}</strong>
    </div>
  );
}

export function EarningsView({ earnings, error, onRetry }: {
  earnings?: EarningsResponse;
  error?: string | ApiError;
  onRetry?: () => void;
}) {
  return (
    <Screen>
      <PageLink href="/profile" className="jk-phone-only" />
      <Title>{t.title}</Title>
      {!earnings && !error && <LoadingState label={t.loading} />}
      {error && <RequestState error={error} fallback={t.error} retry={onRetry} />}
      {earnings && <>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[4] }}>
          <Total label={t.paidTotal} cents={earnings.paid_cents} currency={earnings.currency} />
          <Total label={t.onItsWayTotal} cents={earnings.on_its_way_cents} currency={earnings.currency} />
          <Total label={t.heldTotal} cents={earnings.held_cents} currency={earnings.currency} />
        </div>
        {earnings.bookings.length === 0 && <EmptyState message={t.empty} action={<><Body>{t.emptyHint}</Body><Link href="/bookings" className="jk-btn" style={{ display: 'inline-grid', alignItems: 'center', minHeight: size.touchMin, color: c('link') }}>{en.screenState.viewBookings}</Link></>} />}
        {earnings.bookings.length > 0 && <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {earnings.bookings.map((row) => (
            <li key={row.booking_id} style={{ borderBottom: `1px solid ${c('border')}` }}>
              <Link href={`/bookings/${row.booking_id}`} className="jk-btn" style={{
                minHeight: size.touchMin, paddingBlock: space[3], display: 'flex', flexWrap: 'wrap', alignItems: 'center',
                columnGap: space[3], rowGap: space[1], color: c('text'), textDecoration: 'none',
              }}>
                {/* As in JobHeading: with less room than this for the title, the amount goes to the next line. */}
                <div style={{ minWidth: 0, flex: '1 1 7em', display: 'grid', gap: space[1] }}>
                  <strong style={{ ...text(type.title3), overflowWrap: 'anywhere' }}>{row.job_title ?? t.fallbackJob}</strong>
                  {row.client_first_name && <span style={{ ...text(type.caption), color: c('textSecondary') }}>
                    {t.client.replace('{name}', row.client_first_name)}
                  </span>}
                  <span style={{ ...text(type.caption), color: c('textSecondary') }}>{t.status[row.status]}</span>
                </div>
                <div style={{ display: 'grid', gap: space[1], textAlign: 'right', fontVariantNumeric: 'tabular-nums', ...text(type.body) }}>
                  {row.paid_cents > 0 && <span>{t.paid}: {formatMoney(row.paid_cents, earnings.currency)}</span>}
                  {row.on_its_way_cents > 0 && <span>
                    {row.status !== 'payout_failed' && `${t.onItsWay}: `}{formatMoney(row.on_its_way_cents, earnings.currency)}
                  </span>}
                  {row.held_cents > 0 && <span>{t.held}: {formatMoney(row.held_cents, earnings.currency)}</span>}
                </div>
              </Link>
            </li>
          ))}
        </ul>}
      </>}
    </Screen>
  );
}

export default function Earnings() {
  const { token } = useSession();
  const [earnings, setEarnings] = useState<EarningsResponse>();
  const [error, setError] = useState<string | ApiError>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    let active = true;
    setError(undefined);
    getEarnings({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      (result) => active && setEarnings(result),
      (e) => active && setError(e instanceof ApiError ? e : 'unknown'),
    );
    return () => { active = false; };
  }, [token, attempt]);

  return <EarningsView earnings={earnings} error={token === null ? 'unauthenticated' : error}
    onRetry={token ? () => setAttempt((n) => n + 1) : undefined} />;
}
