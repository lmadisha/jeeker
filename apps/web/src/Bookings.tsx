'use client';

import { ApiError, getBooking, getMe, listBookings, resumeCheckout } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { bookingCheckoutErrorText, en, errorText } from '@jeeker/i18n';
import {
  bookingGroup, formatJobStart, formatMoney, type Booking, type BookingGroup,
  type BookingListItem, type BookingRole,
} from '@jeeker/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.bookings;
const groups: BookingGroup[] = ['upcoming', 'to_confirm', 'completed', 'disputed'];
const roles: BookingRole[] = ['worker', 'client'];

function BookingDetail({ booking, token }: { booking: Booking; token: string }) {
  const [sending, setSending] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string>();
  const inFlight = useRef(false);

  async function continuePayment() {
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setCheckoutError(undefined);
    try {
      const { checkout_url } = await resumeCheckout({ baseUrl: apiBaseUrl, getToken: () => token }, booking.id);
      window.location.assign(checkout_url);
    } catch (failure) {
      setCheckoutError(bookingCheckoutErrorText(failure instanceof ApiError ? failure.code : 'unknown'));
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  const { job, other_party, currency, role, status } = booking;
  const amounts = [[t.price, booking.price_cents]] as [string, number][];
  if (role === 'client') amounts.push([t.fee, booking.fee_cents], [t.total, booking.total_cents]);

  return (
    <>
      <Title>{job.title ?? t.jobUnavailable}</Title>
      <Body>{t.statuses[status]}</Body>
      <time dateTime={job.starts_at} style={text(type.bodyLg)}>{formatJobStart(job.starts_at)}</time>
      {job.area && <Body>{job.area}</Body>}
      {other_party.first_name && <Body>{`${t[role === 'client' ? 'worker' : 'client']}: ${other_party.first_name}`}</Body>}
      <Body>{`${t.address}: ${job.address ?? t.addressPending}`}</Body>
      <dl style={{ ...text(type.bodyLg), margin: 0, display: 'grid', gap: space[2] }}>
        {amounts.map(([label, cents]) => (
          <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: space[3] }}>
            <dt>{label}</dt>
            <dd style={{ margin: 0 }}>{formatMoney(cents, currency)}</dd>
          </div>
        ))}
      </dl>
      {role === 'client' && status === 'awaiting_payment' && (
        <>
          {checkoutError && <ErrorText>{checkoutError}</ErrorText>}
          <Button
            label={sending ? en.confirmHire.openingCheckout : t.continuePayment}
            disabled={sending}
            onClick={() => void continuePayment()}
          />
        </>
      )}
    </>
  );
}

function BookingList({ bookings, availableRoles }: { bookings: BookingListItem[]; availableRoles: BookingRole[] }) {
  const [role, setRole] = useState<BookingRole>();
  const selectedRole = role && availableRoles.includes(role) ? role : availableRoles[0];
  const [group, setGroup] = useState<BookingGroup>('upcoming');
  const visible = bookings.filter((item) => item.role === selectedRole && bookingGroup(item.status, item.role) === group);

  return (
    <>
      <Title>{t.title}</Title>
      {availableRoles.length > 1 && (
        <div role="group" aria-label={t.roleLabel} style={{ display: 'flex', gap: space[2] }}>
          {availableRoles.map((role) => (
            <button key={role} type="button" className="jk-btn" aria-pressed={role === selectedRole}
              style={choiceStyle(role === selectedRole)}
              onClick={() => { setRole(role); setGroup('upcoming'); }}>{t[role]}</button>
          ))}
        </div>
      )}
      <div role="tablist" aria-label={t.groupLabel} style={{ display: 'flex', flexWrap: 'nowrap', overflowX: 'auto', whiteSpace: 'nowrap', padding: space[1], gap: space[2] }}>
        {groups.map((item, index) => (
          <button key={item} id={`booking-tab-${item}`} type="button" className="jk-btn" role="tab"
            aria-selected={group === item} aria-controls="booking-panel" tabIndex={group === item ? 0 : -1}
            style={choiceStyle(group === item)} onClick={() => setGroup(item)}
            onKeyDown={(event) => {
              const nextIndex = {
                ArrowLeft: (index + groups.length - 1) % groups.length,
                ArrowRight: (index + 1) % groups.length,
                Home: 0,
                End: groups.length - 1,
              }[event.key];
              if (nextIndex === undefined) return;
              event.preventDefault();
              const next = groups[nextIndex]!;
              setGroup(next);
              document.getElementById(`booking-tab-${next}`)?.focus();
            }}>
            {selectedRole === 'worker' && item === 'to_confirm' ? t.workerToConfirm : t.groups[item]}
          </button>
        ))}
      </div>
      <section id="booking-panel" role="tabpanel" aria-labelledby={`booking-tab-${group}`} tabIndex={0} className="jk-btn">
        {visible.length === 0 ? <Body>{t.empty[group]}</Body> : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {visible.map(({ id, job, other_party, role, status, currency, price_cents, total_cents }) => (
              <li key={id} style={{ borderBottom: `1px solid ${c('border')}` }}>
                <Link href={`/bookings/${id}`} className="jk-btn" style={{
                  ...text(type.bodyLg), display: 'grid', gap: space[1], padding: space[3],
                  minHeight: size.touchMin, color: c('text'), textDecoration: 'none',
                }}>
                  <strong>{job.title ?? t.jobUnavailable}</strong>
                  <time dateTime={job.starts_at}>{formatJobStart(job.starts_at)}</time>
                  {other_party.first_name && <span>{other_party.first_name}</span>}
                  <span>{t.statuses[status]} · {formatMoney(role === 'client' ? total_cents : price_cents, currency)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function choiceStyle(selected: boolean) {
  return {
    ...text(type.button), flex: '1 0 auto', minHeight: size.touchMin, paddingInline: space[2],
    color: c(selected ? 'link' : 'text'), background: c('canvas'),
    border: 0, borderBottom: `2px solid ${c(selected ? 'action' : 'border')}`,
  };
}

type Result = { booking: Booking } | { bookings: BookingListItem[]; availableRoles: BookingRole[] } | { error: string };

function BookingRead({ token, id }: { token: string | null | undefined; id?: string }) {
  const [result, setResult] = useState<Result>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    let active = true;
    const client = { baseUrl: apiBaseUrl, getToken: () => token };
    const read = id === undefined
      ? Promise.all([listBookings(client), getMe(client)]).then(([bookings, me]) => {
          const accountRoles = roles.filter((role) => me.types.includes(role));
          const bookingRoles = bookings.map((booking) => booking.role);
          return { bookings, availableRoles: [...new Set([...accountRoles, ...bookingRoles])] };
        })
      : getBooking(client, id).then((booking) => ({ booking }));
    read.then(
      (data) => { if (active) setResult(data); },
      (error: unknown) => { if (active) setResult({ error: error instanceof ApiError ? error.code : 'unknown' }); },
    );
    return () => { active = false; };
  }, [id, token, attempt]);

  const error = token === null ? 'unauthenticated' : result && 'error' in result ? result.error : undefined;
  const retry = error && !['unauthenticated', 'permission_denied', 'not_found'].includes(error);

  return (
    <Screen>
      {id !== undefined && (
        <Link className="jk-btn" href="/bookings" style={{
          ...text(type.button), alignSelf: 'flex-start', display: 'grid', alignItems: 'center',
          minHeight: size.touchMin, color: c('link'),
        }}>{t.title}</Link>
      )}
      {error || !result ? (
        <>
          <Title>{id === undefined ? t.title : t.detail}</Title>
          {error
            ? <ErrorText>{error === 'not_found' ? t.missing : errorText(error)}</ErrorText>
            : <div role="status"><Body>{id === undefined ? t.loading : t.loadingDetail}</Body></div>}
          {retry && <Button label={t.retry} onClick={() => { setResult(undefined); setAttempt(attempt + 1); }} />}
        </>
      ) : 'booking' in result && token ? <BookingDetail booking={result.booking} token={token} />
        : 'bookings' in result && <BookingList bookings={result.bookings} availableRoles={result.availableRoles} />}
    </Screen>
  );
}

export function MyBookingsPage() {
  const { token } = useSession();
  return <BookingRead key={token} token={token} />;
}

export function BookingDetailPage() {
  const { token } = useSession();
  const { id } = useParams<{ id: string }>();
  return <BookingRead key={`${id}:${token}`} id={id} token={token} />;
}
