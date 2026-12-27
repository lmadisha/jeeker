import { getBooking, pollBooking, watchPaymentWindow, type PaymentWaitSnapshot } from '@jeeker/api-client';
import { space } from '@jeeker/design-tokens';
import { bookingPaymentTime, en, errorText } from '@jeeker/i18n';
import { paymentWaitState, paymentWindowClosed } from '@jeeker/shared';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { LoadingState, OfflineState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, Screen, Title } from './signin/ui';

const t = en.paymentWaiting;

function PaymentStatus({ id, token }: { id: string; token: string | null | undefined }) {
  const router = useRouter();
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

  const focused = useIsFocused();
  useEffect(() => {
    if (!token || !focused) return;
    return pollBooking(
      () => getBooking({ baseUrl: apiBaseUrl, getToken: () => token, liveOnly: true }, id),
      (next) => setSnapshot((previous) => ({ ...next, booking: next.booking ?? previous.booking })),
    );
  }, [token, id, attempt, focused]);

  function retry() {
    setSnapshot({ booking });
    setAttempt((previous) => previous + 1);
  }

  if (token === null || error?.code === 'unauthenticated') {
    return (
      <>
        <Body>{errorText('unauthenticated')}</Body>
        <Button label={t.signIn} onPress={() => router.navigate('/phone')} />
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
        <Button
          label={t.backToJobs}
          onPress={() => router.dismissTo('/jobs')}
        />
      </>
    );
  }
  return (
    <>
      {offline && <OfflineState message={t.offline} />}
      <View accessibilityLiveRegion="polite">
        {paymentClosed ? (
          <>
            <Body>{en.bookings.statuses.cancelled}</Body>
            <Body>{errorText('payment_window_closed')}</Body>
          </>
        ) : (status || timedOut) && <Body>{t[status ?? 'timed_out']}</Body>}
        {!status && !timedOut && !offline && !error && <LoadingState label={t.loading} rows={1} />}
      </View>
      {paymentDeadline && !paymentClosed && <Body>{bookingPaymentTime(paymentDeadline, paymentTime)}</Body>}
      {error && <RequestState error={error} />}
      {(error || timedOut || paymentClosed) && <Button label={error && !timedOut && !paymentClosed ? t.retry : t.checkAgain} onPress={retry} />}
      {booking && (status === 'closed' || status === 'confirmed') && (
        <Button
          label={t.backToJob}
          onPress={() =>
            router.dismissTo({ pathname: '/jobs/[id]', params: { id: booking.job_id } })
          }
        />
      )}
      {/* Takes the place of this page, so Back from the booking does not return here. */}
      <Button
        label={en.bookings.bookingLink}
        onPress={() => router.dismissTo({ pathname: '/bookings/[id]', params: { id } })}
      />
    </>
  );
}

export default function PaymentWaiting() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token } = useSession();

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: space[4] }}>
        <Title>{t.title}</Title>
        <PaymentStatus key={`${id}:${token}`} id={id} token={token} />
      </ScrollView>
    </Screen>
  );
}
