import { ApiError, getEarnings } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { formatMoney, type EarningsResponse } from '@jeeker/shared';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';

import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, Screen, Title, useTheme } from './signin/ui';

const t = en.earnings;

function Total({ label, cents, currency }: { label: string; cents: number; currency: string }) {
  const { colours } = useTheme();
  return (
    <View style={{ flexGrow: 1, gap: space[1] }}>
      <Text style={{ ...type.label, color: colours.textSecondary }}>{label}</Text>
      <Text style={{ ...type.title2, color: colours.text, fontVariant: ['tabular-nums'] }}>{formatMoney(cents, currency)}</Text>
    </View>
  );
}

export default function Earnings() {
  const { colours } = useTheme();
  const { fontScale } = useWindowDimensions();
  // Enlarged text leaves too little room beside the title, so the amount goes below it.
  const layout = fontScale < 1.5
    ? { flexDirection: 'row', alignItems: 'center', gap: space[3] } as const
    : { alignItems: 'flex-start', gap: space[1] } as const;
  const router = useRouter();
  const { token } = useSession();
  const [earnings, setEarnings] = useState<EarningsResponse>();
  const [error, setError] = useState<string | ApiError>();
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    setError(undefined);
    getEarnings({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      (result) => active && setEarnings(result),
      (e) => active && setError(e instanceof ApiError ? e : 'unknown'),
    );
    return () => { active = false; };
  }, [token, attempt]));

  const failure = token === null ? 'unauthenticated' : error;
  return (
    <Screen scroll tab>
      <Title>{t.title}</Title>
      {!earnings && !failure && <LoadingState label={t.loading} />}
      {failure && <RequestState error={failure} fallback={t.error} retry={token ? () => setAttempt((n) => n + 1) : undefined} />}
      {earnings && <>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[4] }}>
          <Total label={t.paidTotal} cents={earnings.paid_cents} currency={earnings.currency} />
          <Total label={t.onItsWayTotal} cents={earnings.on_its_way_cents} currency={earnings.currency} />
          <Total label={t.heldTotal} cents={earnings.held_cents} currency={earnings.currency} />
        </View>
        {earnings.bookings.length === 0 && <EmptyState message={t.empty} action={<><Body>{t.emptyHint}</Body><Link href="/bookings" asChild><Button quiet label={en.screenState.viewBookings} onPress={() => {}} /></Link></>} />}
        {earnings.bookings.map((row) => (
          <Pressable key={row.booking_id} accessibilityRole="link" onPress={() => router.push(`/bookings/${row.booking_id}`)}
            style={{
              minHeight: size.touchMin, paddingVertical: space[3], ...layout, borderBottomWidth: 1, borderColor: colours.border,
            }}>
            <View style={{ flex: 1, gap: space[1] }}>
              <Text style={{ ...type.title3, color: colours.text }}>{row.job_title ?? t.fallbackJob}</Text>
              {row.client_first_name && <Text style={{ ...type.caption, color: colours.textSecondary }}>
                {t.client.replace('{name}', row.client_first_name)}
              </Text>}
              <Text style={{ ...type.caption, color: colours.textSecondary }}>{t.status[row.status]}</Text>
            </View>
            <View style={{ gap: space[1], alignItems: 'flex-end' }}>
              {row.paid_cents > 0 && <Text style={{ ...type.body, color: colours.text, fontVariant: ['tabular-nums'] }}>
                {t.paid}: {formatMoney(row.paid_cents, earnings.currency)}
              </Text>}
              {row.on_its_way_cents > 0 && <Text style={{ ...type.body, color: colours.text, fontVariant: ['tabular-nums'] }}>
                {row.status !== 'payout_failed' && `${t.onItsWay}: `}{formatMoney(row.on_its_way_cents, earnings.currency)}
              </Text>}
              {row.held_cents > 0 && <Text style={{ ...type.body, color: colours.text, fontVariant: ['tabular-nums'] }}>
                {t.held}: {formatMoney(row.held_cents, earnings.currency)}
              </Text>}
            </View>
          </Pressable>
        ))}
      </>}
      {/* Earnings is a tab without a place in the bar, so this is a change of tab. */}
      <Button quiet label={en.push.back} onPress={() => router.navigate('/profile')} />
    </Screen>
  );
}
