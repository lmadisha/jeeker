'use client';

import { getBooking, pollBooking, watchPaymentWindow, type PaymentWaitSnapshot } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { bookingPaymentTime, en, errorText } from '@jeeker/i18n';
import { paymentWaitState, paymentWindowClosed } from '@jeeker/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.paymentWaiting;

function PaymentLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="jk-btn"
      style={{
        ...text(type.button),
        display: 'grid',
        placeItems: 'center',
        minHeight: size.touchMin,
        color: c('link'),
      }}
    >
      {label}
    </Link>
  );
}

function PaymentStatus({ id, token }: { id: string; token: string | null | undefined }) {
  const [snapshot, setSnapshot] = useState<PaymentWaitSnapshot>({});
  const [attempt, setAttempt] = useState(0);
  const { booking, offline, timedOut, error } = snapshot;
  const [, updateTime] = useState(0);
  const paymentDeadline = booking?.role === 'client' && booking.status === 'awaiting_payment' ? booking.expires_at : null;
  const paymentTime = Date.now();
  const paymentClosed = booking?.role === 'client' && paymentWindowClosed(booking, paymentTime);
  const status = paymentClosed ? 'closed' : booking && paymentWaitState(booking.status, !!timedOut);

  useEffect(() => {
    if (!paymentDeadline || paymentClosed) return;
    return watchPaymentWindow(paymentDeadline, () => updateTime((tick) => tick + 1));
  }, [paymentDeadline, paymentClosed]);

  // The local deadline is only a hint: refresh once so a booking funded meanwhile is not shown as cancelled.
  const closedLocally = paymentClosed && booking?.status === 'awaiting_payment';
  useEffect(() => {
    if (closedLocally) setAttempt((previous) => previous + 1);
  }, [closedLocally]);

  useEffect(() => {
    if (!token) return;
    return pollBooking(
      () => getBooking({ baseUrl: apiBaseUrl, getToken: () => token }, id),
      (next) => setSnapshot((previous) => ({ ...next, booking: next.booking ?? previous.booking })),
    );
  }, [token, id, attempt]);

  function retry() {
    setSnapshot({ booking });
    setAttempt((previous) => previous + 1);
  }

  if (token === null || error?.code === 'unauthenticated') {
    return (
      <>
        <Body>{errorText('unauthenticated')}</Body>
        <PaymentLink href="/phone" label={t.signIn} />
      </>
    );
  }
  if (error?.code === 'not_found' || error?.code === 'permission_denied') {
    const missing = error.code === 'not_found';
    return (
      <>
        <Body>{missing ? t.missing : t.notAllowed}</Body>
        <PaymentLink
          href={missing ? '/jobs' : '/basic-details'}
          label={missing ? t.backToJobs : t.account}
        />
      </>
    );
  }
  return (
    <>
      {offline && (
        <div
          role="status"
          style={{ padding: space[3], backgroundColor: c('surface'), borderRadius: radius.md }}
        >
          <Body>{t.offline}</Body>
        </div>
      )}
      <div role="status">
        {paymentClosed ? (
          <>
            <Body>{en.bookings.statuses.cancelled}</Body>
            <Body>{errorText('payment_window_closed')}</Body>
          </>
        ) : (status || timedOut) && <Body>{t[status ?? 'timed_out']}</Body>}
        {!status && !timedOut && !offline && !error && (
          <div
            aria-label={t.loading}
            aria-busy="true"
            style={{
              height: size.controlMd,
              borderRadius: radius.md,
              backgroundColor: c('surface'),
            }}
          />
        )}
      </div>
      {paymentDeadline && !paymentClosed && <Body>{bookingPaymentTime(paymentDeadline, paymentTime)}</Body>}
      {error && <ErrorText>{error.message || errorText(error.code)}</ErrorText>}
      {(error || timedOut || paymentClosed) && <Button label={error && !timedOut && !paymentClosed ? t.retry : t.checkAgain} onClick={retry} />}
      {booking && (status === 'closed' || status === 'confirmed') && (
        <PaymentLink href={`/jobs/${booking.job_id}`} label={t.backToJob} />
      )}
      {booking && status === 'confirmed' && (
        <PaymentLink href={`/bookings/${booking.id}`} label={en.bookings.bookingLink} />
      )}
    </>
  );
}

export default function PaymentWaiting() {
  const { id } = useParams<{ id: string }>();
  const { token } = useSession();

  return (
    <Screen>
      <Title>{t.title}</Title>
      <PaymentStatus key={`${id}:${token}`} id={id} token={token} />
    </Screen>
  );
}
