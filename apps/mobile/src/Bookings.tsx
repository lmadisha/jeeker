import { ApiError, getBooking, getMe, listBookings } from '@jeeker/api-client';
import { fontFamily, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import {
  bookingGroup, formatJobStart, formatMoney, type Booking, type BookingGroup,
  type BookingListItem, type BookingRole,
} from '@jeeker/shared';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, Title, useTheme } from './signin/ui';

const t = en.bookings;
const groups: BookingGroup[] = ['upcoming', 'to_confirm', 'completed', 'disputed'];
const roles: BookingRole[] = ['worker', 'client'];

function BookingDetail({ booking }: { booking: Booking }) {
  const router = useRouter();
  const { job, other_party, currency, role, status } = booking;
  const amounts = [[t.price, booking.price_cents]] as [string, number][];
  if (role === 'client') amounts.push([t.fee, booking.fee_cents], [t.total, booking.total_cents]);

  return (
    <>
      <Title>{job.title ?? t.jobUnavailable}</Title>
      <Body>{t.statuses[status]}</Body>
      <Body>{formatJobStart(job.starts_at)}</Body>
      {job.area && <Body>{job.area}</Body>}
      {other_party.first_name && <Body>{`${t[role === 'client' ? 'worker' : 'client']}: ${other_party.first_name}`}</Body>}
      <Body>{`${t.address}: ${job.address ?? t.addressPending}`}</Body>
      <View style={{ gap: space[2] }}>
        {amounts.map(([label, cents]) => (
          <View key={label} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space[3] }}>
            <Body>{label}</Body>
            <Body secondary={false}>{formatMoney(cents, currency)}</Body>
          </View>
        ))}
      </View>
      {role === 'client' && status === 'awaiting_payment' && (
        <Button label={t.continuePayment} onPress={() => router.push({
          pathname: '/bookings/[id]/payment', params: { id: booking.id },
        })} />
      )}
    </>
  );
}

function Choice({ label, selected, tab, onPress }: {
  label: string; selected: boolean; tab?: boolean; onPress: () => void;
}) {
  const { colours } = useTheme();
  return (
    <Pressable accessibilityRole={tab ? 'tab' : 'button'} accessibilityState={{ selected }}
      onPress={onPress} style={({ pressed }) => ({
        flexGrow: 1, minHeight: size.touchMin, minWidth: size.touchMin, paddingHorizontal: space[2],
        justifyContent: 'center', alignItems: 'center', borderBottomWidth: 2,
        borderColor: selected ? colours.action : colours.border,
        backgroundColor: pressed ? colours.surface : colours.canvas,
      })}>
      <Text style={{ ...type.button, fontFamily: fontFamily.text, color: selected ? colours.link : colours.text }}>{label}</Text>
    </Pressable>
  );
}

function BookingList({ bookings, availableRoles }: { bookings: BookingListItem[]; availableRoles: BookingRole[] }) {
  const router = useRouter();
  const { colours } = useTheme();
  const [selectedRole, setRole] = useState(availableRoles[0]);
  const [group, setGroup] = useState<BookingGroup>('upcoming');
  const visible = bookings.filter((item) => item.role === selectedRole && bookingGroup(item.status, item.role) === group);

  return (
    <>
      <Title>{t.title}</Title>
      {availableRoles.length > 1 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {availableRoles.map((role) => <Choice key={role} label={t[role]} selected={role === selectedRole}
            onPress={() => { setRole(role); setGroup('upcoming'); }} />)}
        </View>
      )}
      <ScrollView horizontal accessibilityRole="tablist" accessibilityLabel={t.groupLabel}
        contentContainerStyle={{ flexGrow: 1, gap: space[2] }}>
        {groups.map((item) => <Choice key={item} tab selected={group === item} onPress={() => setGroup(item)}
          label={selectedRole === 'worker' && item === 'to_confirm' ? t.workerToConfirm : t.groups[item]} />)}
      </ScrollView>
      {visible.length === 0 ? <Body>{t.empty[group]}</Body> : (
        <View>
          {visible.map(({ id, job, other_party, role, status, currency, price_cents, total_cents }) => (
            <Pressable key={id} accessibilityRole="link"
              onPress={() => router.push({ pathname: '/bookings/[id]', params: { id } })}
              style={({ pressed }) => ({
                gap: space[1], minHeight: size.touchMin, padding: space[3], borderBottomWidth: 1,
                borderColor: colours.border, backgroundColor: pressed ? colours.surface : colours.canvas,
              })}>
              <Text style={{ ...type.label, fontFamily: fontFamily.text, color: colours.text }}>
                {job.title ?? t.jobUnavailable}
              </Text>
              <Body>{formatJobStart(job.starts_at)}</Body>
              {other_party.first_name && <Body>{other_party.first_name}</Body>}
              <Body>{`${t.statuses[status]} · ${formatMoney(role === 'client' ? total_cents : price_cents, currency)}`}</Body>
            </Pressable>
          ))}
        </View>
      )}
    </>
  );
}

type Result = { booking: Booking } | { bookings: BookingListItem[]; availableRoles: BookingRole[] } | { error: string };

function BookingRead({ token, id }: { token: string | null | undefined; id?: string }) {
  const focused = useIsFocused();
  const router = useRouter();
  const [result, setResult] = useState<Result>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token || !focused) return;
    let active = true;
    const client = { baseUrl: apiBaseUrl, getToken: () => token };
    const read = id === undefined
      ? Promise.all([listBookings(client), getMe(client)]).then(([bookings, me]) => ({
          bookings, availableRoles: roles.filter((role) => me.types.includes(role)),
        }))
      : getBooking(client, id).then((booking) => ({ booking }));
    read.then(
      (data) => { if (active) setResult(data); },
      (error: unknown) => { if (active) setResult({ error: error instanceof ApiError ? error.code : 'unknown' }); },
    );
    return () => { active = false; };
  }, [id, token, attempt, focused]);

  const error = token === null ? 'unauthenticated' : result && 'error' in result ? result.error : undefined;
  const retry = error && !['unauthenticated', 'permission_denied', 'not_found'].includes(error);

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: space[4], paddingBottom: space[6] }}>
        {id !== undefined && (
          <View style={{ alignSelf: 'flex-start' }}>
            <Button quiet label={t.title} onPress={() => router.dismissTo('/bookings')} />
          </View>
        )}
        {error || !result ? (
          <>
            <Title>{id === undefined ? t.title : t.detail}</Title>
            {error
              ? <ErrorText>{error === 'not_found' ? t.missing : errorText(error)}</ErrorText>
              : <View accessibilityLiveRegion="polite"><Body>{id === undefined ? t.loading : t.loadingDetail}</Body></View>}
            {retry && <Button label={t.retry} onPress={() => { setResult(undefined); setAttempt(attempt + 1); }} />}
          </>
        ) : 'booking' in result ? <BookingDetail booking={result.booking} />
          : 'bookings' in result && <BookingList bookings={result.bookings} availableRoles={result.availableRoles} />}
      </ScrollView>
    </Screen>
  );
}

export function MyBookingsPage() {
  const { token } = useSession();
  return <BookingRead key={token} token={token} />;
}

export function BookingDetailPage() {
  const { token } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  return <BookingRead key={`${id}:${token}`} id={id} token={token} />;
}
