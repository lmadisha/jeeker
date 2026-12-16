'use client';

import { getBooking, pollBooking, watchPaymentWindow, type PaymentWaitSnapshot } from '@jeeker/api-client';
import { size, type } from '@jeeker/design-tokens';
import { bookingPaymentTime, en, errorText } from '@jeeker/i18n';
import { paymentWaitState, paymentWindowClosed } from '@jeeker/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { LoadingState, OfflineState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, Screen, text, Title } from './signin/ui';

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
      () => getBooking({ baseUrl: apiBaseUrl, getToken: () => token, liveOnly: true }, id),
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
  if (error?.status === 403 || error?.code === 'id_not_verified') {
    return <RequestState error={error} prerequisite={{ href: '/bookings', label: en.screenState.viewBookings }} />;
  }
  if (error?.code === 'not_found') {
    return (
      <>
        <Body>{t.missing}</Body>
        <PaymentLink
          href="/jobs"
          label={t.backToJobs}
        />
      </>
    );
  }
  return (
    <>
      {offline && <OfflineState message={t.offline} />}
      <div role="status">
        {paymentClosed ? (
          <>
            <Body>{en.bookings.statuses.cancelled}</Body>
            <Body>{errorText('payment_window_closed')}</Body>
          </>
        ) : (status || timedOut) && <Body>{t[status ?? 'timed_out']}</Body>}
        {!status && !timedOut && !offline && !error && <LoadingState label={t.loading} rows={1} />}
      </div>
      {paymentDeadline && !paymentClosed && <Body>{bookingPaymentTime(paymentDeadline, paymentTime)}</Body>}
      {error && <RequestState error={error} />}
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
