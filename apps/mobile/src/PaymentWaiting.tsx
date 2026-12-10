import { getBooking, pollBooking, watchPaymentWindow, type PaymentWaitSnapshot } from '@jeeker/api-client';
import { radius, size, space } from '@jeeker/design-tokens';
import { bookingPaymentTime, en, errorText } from '@jeeker/i18n';
import { paymentWaitState, paymentWindowClosed } from '@jeeker/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, Title, useTheme } from './signin/ui';

const t = en.paymentWaiting;

function PaymentStatus({ id, token }: { id: string; token: string | null | undefined }) {
  const router = useRouter();
  const { colours } = useTheme();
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
        <Button label={t.signIn} onPress={() => router.navigate('/phone')} />
      </>
    );
  }
  if (error?.code === 'not_found' || error?.code === 'permission_denied') {
    const missing = error.code === 'not_found';
    return (
      <>
        <Body>{missing ? t.missing : t.notAllowed}</Body>
        <Button
          label={missing ? t.backToJobs : t.account}
          onPress={() => router.navigate(missing ? '/jobs' : '/basic-details')}
        />
      </>
    );
  }
  return (
    <>
      {offline && (
        <View
          accessibilityLiveRegion="polite"
          style={{ padding: space[3], backgroundColor: colours.surface, borderRadius: radius.md }}
        >
          <Body>{t.offline}</Body>
        </View>
      )}
      <View accessibilityLiveRegion="polite">
        {paymentClosed ? (
          <>
            <Body>{en.bookings.statuses.cancelled}</Body>
            <Body>{errorText('payment_window_closed')}</Body>
          </>
        ) : (status || timedOut) && <Body>{t[status ?? 'timed_out']}</Body>}
        {!status && !timedOut && !offline && !error && (
          <View
            accessible
            accessibilityLabel={t.loading}
            accessibilityState={{ busy: true }}
            style={{
              height: size.controlMd,
              borderRadius: radius.md,
              backgroundColor: colours.surface,
            }}
          />
        )}
      </View>
      {paymentDeadline && !paymentClosed && <Body>{bookingPaymentTime(paymentDeadline, paymentTime)}</Body>}
      {error && <ErrorText>{error.message || errorText(error.code)}</ErrorText>}
      {(error || timedOut || paymentClosed) && <Button label={error && !timedOut && !paymentClosed ? t.retry : t.checkAgain} onPress={retry} />}
      {booking && (status === 'closed' || status === 'confirmed') && (
        <Button
          label={t.backToJob}
          onPress={() =>
            router.navigate({ pathname: '/jobs/[id]', params: { id: booking.job_id } })
          }
        />
      )}
      {booking && status === 'confirmed' && (
        <Button
          label={en.bookings.bookingLink}
          onPress={() => router.navigate({ pathname: '/bookings/[id]', params: { id: booking.id } })}
        />
      )}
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
