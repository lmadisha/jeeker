import { ApiError, confirmBooking, getBooking, getMe, listBookings, markDone, newIdempotencyKey, resumeCheckout, uploadProofPhoto, watchPaymentWindow, type OfflineQueue } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { bookingCheckoutErrorText, bookingCompletionErrorText, bookingConfirmErrorText, bookingPaymentTime, bookingReleaseTime, en, errorText } from '@jeeker/i18n';
import {
  AUTO_RELEASE_HOURS, bookingGroup, bookingReviewState, formatJobStart, formatMoney, isBookingDisputable, paymentWindowClosed,
  PAYOUT_SWEEP_SECONDS, PROOF_PHOTO_MAX_COUNT, type Booking, type BookingGroup, type BookingProofPhoto,
  type BookingListItem, type BookingRole,
} from '@jeeker/shared';
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync } from 'expo-image-picker';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { useEffect, useRef, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, Text, View } from 'react-native';

import { LoadingState, EmptyState, RequestState, NotAllowedState } from './components/ScreenState';
import { BookingReview } from './BookingReview';
import { apiBaseUrl } from './config';
import { useOffline } from './connectivity';
import { compressPhoto } from './compressPhoto';
import { useQueueSnapshot } from './offline-writes';
import { useMe } from './me';
import { useSession } from './session';
import { NotVerified } from './NotVerified';
import { Body, Button, ErrorText, PageScroll, Screen, Title, useTheme } from './signin/ui';

const t = en.bookings;
const groups: BookingGroup[] = ['upcoming', 'to_confirm', 'completed', 'disputed'];
const roles: BookingRole[] = ['worker', 'client'];

function ProofPhotos({ photos }: { photos: BookingProofPhoto[] }) {
  if (photos.length === 0) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
      {photos.map(({ id, url }, index) => (
        <Image key={id} accessible accessibilityRole="image" source={{ uri: url, cache: 'reload' }} resizeMode="cover"
          accessibilityLabel={t.proofPhoto.replace('{number}', String(index + 1))}
          style={{ width: space[16], height: space[16], borderRadius: radius.sm }} />
      ))}
    </View>
  );
}

type MarkDoneProps = {
  booking: Booking;
  token: string;
  completionKey: string;
  queue?: OfflineQueue;
  onBack: () => void;
  onChange: (booking: Booking) => void;
  onDone: (booking: Booking) => void;
};

function MarkDone({ booking, token, completionKey, queue, onBack, onChange, onDone }: MarkDoneProps) {
  const [busy, setBusy] = useState<'upload' | 'confirm'>();
  const [error, setError] = useState<string>();
  const inFlight = useRef(false);
  const client = { baseUrl: apiBaseUrl, getToken: () => token };
  const full = booking.proof_photos.length >= PROOF_PHOTO_MAX_COUNT;

  async function run(action: 'upload' | 'confirm', work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(action);
    setError(undefined);
    try {
      await work();
    } catch (failure) {
      const apiError = failure instanceof ApiError ? failure : undefined;
      setError(bookingCompletionErrorText(apiError?.code ?? 'unknown', apiError?.details?.reason,
        formatJobStart(booking.job.starts_at), action === 'upload', PROOF_PHOTO_MAX_COUNT));
    } finally {
      inFlight.current = false;
      setBusy(undefined);
    }
  }

  function confirm() {
    return run('confirm', async () => {
      const submit = () => markDone(client, booking.id, completionKey);
      const updated = queue ? await queue.submit({ kind: 'markDone', target: booking.id, key: completionKey }, submit) : await submit();
      if (updated) onDone(updated);
      else onBack();
    });
  }

  const [pendingPhoto, setPendingPhoto] = useState<{ file: NonNullable<Awaited<ReturnType<typeof compressPhoto>>>; key: string }>();

  async function upload(photo: NonNullable<typeof pendingPhoto>) {
    const stored = await uploadProofPhoto(client, booking.id, photo.file, 'image/jpeg', photo.key);
    onChange({ ...booking, proof_photos: [...booking.proof_photos, stored] });
    setPendingPhoto(undefined);
  }

  function pick(camera: boolean) {
    return run('upload', async () => {
      if (camera && !(await requestCameraPermissionsAsync()).granted) {
        setError(t.cameraDenied);
        return;
      }
      const picker = camera ? launchCameraAsync : launchImageLibraryAsync;
      const selection = await picker({ mediaTypes: ['images'] });
      if (selection.canceled || !selection.assets[0]) return;
      const file = await compressPhoto(selection.assets[0].uri);
      if (!file) throw new ApiError(415, 'unsupported_media_type', '');
      const photo = { file, key: newIdempotencyKey() };
      setPendingPhoto(photo);
      await upload(photo);
    });
  }

  return (
    <>
      <Title>{t.markDone}</Title>
      <Body>{t.releaseWindow.replace('{hours}', String(AUTO_RELEASE_HOURS))}</Body>
      <ProofPhotos photos={booking.proof_photos} />
      {full ? <Body>{t.photoLimit.replace('{count}', String(PROOF_PHOTO_MAX_COUNT))}</Body> : (
        <>
          <Body>{t.addProof}</Body>
          <Body>{t.proofHint.replace('{count}', String(PROOF_PHOTO_MAX_COUNT))}</Body>
          <Button action="write" quiet label={t.takeProof} disabled={!!busy} onPress={() => void pick(true)} />
          <Button action="write" quiet label={t.chooseProof} disabled={!!busy} onPress={() => void pick(false)} />
          {pendingPhoto && error && (
            <Button action="write" quiet label={t.retry} disabled={!!busy} onPress={() => void run('upload', () => upload(pendingPhoto))} />
          )}
        </>
      )}
      {busy === 'confirm' && <LoadingState label={t.confirmingDone} rows={1} />}
      {busy === 'upload' && <LoadingState label={t.proofUploading} />}
      {error && <ErrorText>{error}</ErrorText>}
      <Button action="markDone" label={busy === 'confirm' ? t.confirmingDone : t.confirmDone} disabled={!!busy} onPress={() => void confirm()} />
      <Button quiet label={t.backToBooking} disabled={!!busy} onPress={onBack} />
    </>
  );
}

function BookingDetail({ booking, token, queue, waiting, onChange }: {
  booking: Booking; token: string; onChange: (booking: Booking) => void;
  queue?: OfflineQueue; waiting: boolean;
}) {
  const offline = useOffline();
  const [completing, setCompleting] = useState(false);
  const [callError, setCallError] = useState(false);
  const { colours } = useTheme();
  const [completionKey] = useState(newIdempotencyKey);
  const [, updateTime] = useState(0);
  const startsAt = Date.parse(booking.job.starts_at);
  const started = Date.now() >= startsAt;
  useEffect(() => {
    if (started || booking.role !== 'worker' || booking.status !== 'funded') return;
    const timeout = setTimeout(() => updateTime((tick) => tick + 1), Math.min(startsAt - Date.now(), 2_147_483_647));
    return () => clearTimeout(timeout);
  });
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string>();
  const paymentDeadline = booking.role === 'client' && booking.status === 'awaiting_payment' ? booking.expires_at : null;
  const [refreshError, setRefreshError] = useState<ApiError | string>();
  async function refreshBooking() {
    setRefreshError(undefined);
    try {
      onChange(await getBooking({ baseUrl: apiBaseUrl, getToken: () => token }, booking.id));
    } catch (failure) {
      setRefreshError(failure instanceof ApiError ? failure : 'unknown');
    }
  }
  const paymentTime = Date.now();
  const cancellationDeadline = booking.status === 'funded' ? booking.original_starts_at : undefined;
  const canQuoteCancellation = cancellationDeadline !== undefined && paymentTime < Date.parse(cancellationDeadline);
  useEffect(() => {
    if (!canQuoteCancellation) return;
    return watchPaymentWindow(cancellationDeadline, () => updateTime((tick) => tick + 1));
  }, [cancellationDeadline, canQuoteCancellation]);
  const paymentClosed = booking.role === 'client' && (paymentWindowClosed(booking, paymentTime)
    || (booking.status === 'awaiting_payment' && checkoutError === 'payment_window_closed'));
  useEffect(() => {
    if (!paymentDeadline || paymentClosed) return;
    return watchPaymentWindow(paymentDeadline, () => updateTime((tick) => tick + 1));
  }, [paymentDeadline, paymentClosed]);
  // The local deadline is only a hint: refresh once so a booking paid meanwhile is not shown as cancelled.
  const closedLocally = paymentClosed && booking.status === 'awaiting_payment' && checkoutError === undefined;
  useEffect(() => {
    if (!closedLocally) return;
    let active = true;
    void getBooking({ baseUrl: apiBaseUrl, getToken: () => token }, booking.id)
      .then((latest) => { if (active) onChange(latest); }).catch(() => {});
    return () => { active = false; };
  }, [closedLocally]);
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => inFlight.current?.abort(), []);

  const [confirming, setConfirming] = useState(false);
  const [releaseKey] = useState(newIdempotencyKey);
  const [releasing, setReleasing] = useState(false);
  const [releaseError, setReleaseError] = useState<string>();
  const releasingRef = useRef(false);

  async function releasePayment() {
    if (releasingRef.current) return;
    releasingRef.current = true;
    setReleasing(true);
    setReleaseError(undefined);
    const client = { baseUrl: apiBaseUrl, getToken: () => token };
    try {
      const updated = await confirmBooking(client, booking.id, releaseKey);
      setConfirming(false);
      onChange(updated);
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code
        : failure instanceof TypeError ? 'network_error' : 'unknown';
      if (code === 'invalid_state') {
        // The automatic release may have completed while the prompt was open.
        const latest = await getBooking(client, booking.id).catch(() => undefined);
        if (latest && latest.status !== 'marked_done') {
          setConfirming(false);
          onChange(latest);
          return;
        }
      }
      setReleaseError(bookingConfirmErrorText(code));
    } finally {
      releasingRef.current = false;
      setReleasing(false);
    }
  }

  async function continuePayment() {
    if (inFlight.current) return;
    const { signal } = (inFlight.current = new AbortController());
    setSending(true);
    setCheckoutError(undefined);
    try {
      const { checkout_url } = await resumeCheckout({ baseUrl: apiBaseUrl, getToken: () => token }, booking.id, undefined, 'app');
      if (signal.aborted) return;
      // Closes itself when the provider redirects to the app URL.
      await WebBrowser.openAuthSessionAsync(checkout_url, Linking.createURL(`bookings/${booking.id}/payment`));
      // navigate, not push: on Android the app link may already have opened this screen.
      if (!signal.aborted) router.navigate({ pathname: '/bookings/[id]/payment', params: { id: booking.id } });
    } catch (failure) {
      if (signal.aborted) return;
      if (failure instanceof ApiError && failure.code === 'phone_required' && failure.details?.party !== 'worker') {
        router.push('/add-phone');
      } else setCheckoutError(failure instanceof ApiError ? failure.code : 'unknown');
    } finally {
      inFlight.current = null;
      if (!signal.aborted) setSending(false);
    }
  }

  if (completing && !waiting && booking.role === 'worker' && booking.status === 'funded') {
    return <MarkDone booking={booking} token={token} completionKey={completionKey} queue={queue}
      onBack={() => setCompleting(false)}
      onChange={onChange}
      onDone={(updated) => { setCompleting(false); onChange(updated); }} />;
  }

  const reviewState = bookingReviewState(booking, Date.now());
  const { job, other_party, contact, currency, role, status } = booking;
  const address = job.address ?? (status === 'awaiting_payment' && !paymentClosed ? t.addressPending : null);
  const paid = role === 'worker' && booking.payout_status === 'sent';
  const amounts = [[t.price, booking.price_cents]] as [string, number][];
  if (role === 'client') amounts.push([t.fee, booking.fee_cents], [t.total, booking.total_cents]);

  return (
    <>
      <Title>{job.title ?? t.jobUnavailable}</Title>
      <Body>{t.statuses[paymentClosed ? 'cancelled' : status]}</Body>
      {status === 'disputed' && <Body live>{en.dispute.open}</Body>}
      {isBookingDisputable(status) && <Button quiet label={en.dispute.title}
        onPress={() => router.push({ pathname: '/bookings/[id]/dispute', params: { id: booking.id } })} />}
      <Body>{formatJobStart(job.starts_at)}</Body>
      {job.area && <Body>{job.area}</Body>}
      {other_party.first_name && <Body>{`${t[role === 'client' ? 'worker' : 'client']}: ${other_party.first_name}`}</Body>}
      {role === 'worker' && booking.application_id && <Button quiet label={en.chat.message}
        onPress={() => router.push({ pathname: '/chats/[applicationId]', params: { applicationId: booking.application_id! } })} />}
      {address && !(role === 'worker' && status === 'completed') && <Body>{`${t.address}: ${address}`}</Body>}
      {!offline && contact ? (
        <View>
          <Body>{contact.first_name ? t.contactName.replace('{name}', contact.first_name) : t.contact}</Body>
          <Pressable accessibilityRole="link" onPress={() => {
            setCallError(false);
            void Linking.openURL(`tel:${contact.phone}`).catch(() => setCallError(true));
          }} style={{ minHeight: size.touchMin, alignSelf: 'flex-start', justifyContent: 'center' }}>
            <Text style={{ ...type.bodyLg, fontFamily: fontFamily.text, color: colours.link, textDecorationLine: 'underline' }}>
              {contact.phone}
            </Text>
          </Pressable>
          {callError && <ErrorText>{t.contactCallError}</ErrorText>}
        </View>
      ) : <Body>{offline ? t.contactOffline : t.contactPending}</Body>}
      {paid ? <Body>{t.paid.replace('{amount}', formatMoney(booking.price_cents, currency))}</Body> : (
        <View style={{ gap: space[2] }}>
          {amounts.map(([label, cents]) => (
            <View key={label} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space[3] }}>
              <Body>{label}</Body>
              <Body secondary={false}>{formatMoney(cents, currency)}</Body>
            </View>
          ))}
        </View>
      )}
      {status === 'marked_done' && booking.auto_release_at && (
        <View accessibilityLiveRegion="polite">
          <Body>{bookingReleaseTime(booking.auto_release_at, Date.now())}</Body>
          {role === 'worker' && <Body>{t.releaseAt.replace('{time}', formatJobStart(booking.auto_release_at))}</Body>}
        </View>
      )}
      <ProofPhotos photos={booking.proof_photos} />
      {(reviewState === 'open' || booking.review?.mine || booking.review?.theirs?.visible) && (
        <Button quiet label={reviewState === 'open' ? en.bookingReview.title : en.bookingReview.view}
          onPress={() => router.push({ pathname: '/bookings/[id]/review', params: { id: booking.id } })} />
      )}
      {reviewState === 'closed' && <Body>{booking.review?.mine ? en.bookingReview.closedPrivate : en.bookingReview.closed}</Body>}
      {booking.payout_status === 'pending' && <Body>{t.payoutPending}</Body>}
      {booking.payout_status === 'failed' && <Body>{t.payoutFailed}</Body>}
      {refreshError && <RequestState error={refreshError} retry={() => void refreshBooking()} />}
      {role === 'client' && status === 'funded' && <NotAllowedState
        message={en.screenState.waitingForCompletion} retry={() => void refreshBooking()} />}
      {role === 'client' && status === 'marked_done' && (confirming
        ? <>
            <Body>{t.releasePrompt.replace('{amount}', formatMoney(booking.price_cents, currency))
              .replace('{worker}', other_party.first_name || t.workerFallback)}</Body>
            {releasing && <LoadingState label={t.releasingPayment} rows={1} />}
            {releaseError && <ErrorText>{releaseError}</ErrorText>}
            <Button action="write" label={releasing ? t.releasingPayment : t.releasePayment}
              disabled={releasing} onPress={() => void releasePayment()} />
            <Button quiet label={t.backToBooking} disabled={releasing}
              onPress={() => { setConfirming(false); setReleaseError(undefined); }} />
          </>
        : <Button action="write" label={t.confirmDone} onPress={() => setConfirming(true)} />)}
      {canQuoteCancellation && (
        <Button quiet label={en.cancellationQuote.action}
          onPress={() => router.push({ pathname: '/bookings/[id]/cancel', params: { id: booking.id } })} />
      )}
      {waiting && <Body live>{en.offlineQueue.completionWaiting}</Body>}
      {role === 'worker' && status === 'funded' && !waiting && (started
        ? <Button action="markDone" label={t.markDone} onPress={() => setCompleting(true)} />
        : <NotAllowedState message={t.notStarted.replace('{time}', formatJobStart(job.starts_at))} retry={() => void refreshBooking()} />)}
      {paymentClosed && <Body>{errorText('payment_window_closed')}</Body>}
      {role === 'client' && status === 'awaiting_payment' && !paymentClosed && (
        <>
          {paymentDeadline && <Body>{bookingPaymentTime(paymentDeadline, paymentTime)}</Body>}
          {checkoutError === 'email_unverified' ? <RequestState error={checkoutError} />
            : checkoutError && <ErrorText>{checkoutError === 'phone_required'
              ? en.signIn.workerPhoneRequired : bookingCheckoutErrorText(checkoutError)}</ErrorText>}
          <Button action="write"
            label={sending ? en.confirmHire.openingCheckout : t.continuePayment}
            disabled={sending}
            onPress={() => void continuePayment()}
          />
        </>
      )}
    </>
  );
}

function Choice({ label, selected, tab, onPress }: {
  label: string; selected: boolean; tab?: boolean; onPress: () => void;
}) {
  const { colours } = useTheme();
  return (
    // React Native passes `tab` on to Android only, so VoiceOver gets a button.
    <Pressable accessibilityRole={tab && Platform.OS !== 'ios' ? 'tab' : 'button'} accessibilityState={{ selected }}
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
  const { side } = useMe();
  const [role, setRole] = useState<BookingRole>();
  // The person's own choice holds until the side changes.
  const [shownSide, setShownSide] = useState(side);
  if (shownSide !== side) {
    setShownSide(side);
    setRole(undefined);
  }
  const selectedRole = [role, side].find((choice) => choice && availableRoles.includes(choice)) ?? availableRoles[0];
  const [group, setGroup] = useState<BookingGroup>('upcoming');
  const visible = bookings.filter((item) => item.role === selectedRole && bookingGroup(item.status, item.role) === group);

  return (
    <>
      <Title>{t.title}</Title>
      {availableRoles.includes('client') && (
        <Pressable accessibilityRole="link" onPress={() => router.push('/payments')}
          style={{ minHeight: size.touchMin, justifyContent: 'center', alignSelf: 'flex-start' }}>
          <Text style={{ ...type.button, color: colours.link }}>{en.payments.link}</Text>
        </Pressable>
      )}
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
      {visible.length === 0 ? <EmptyState message={t.empty[group]} action={selectedRole === 'worker' ? <Button quiet label={en.screenState.browseJobs} onPress={() => router.push('/browse')} /> : <Button quiet label={en.myJobs.title} onPress={() => router.push('/jobs')} />} /> : (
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

type Result = { booking: Booking } | { bookings: BookingListItem[]; availableRoles: BookingRole[] } | { error: string; failure?: ApiError };

function BookingRead({ token, id, queue, reviewing = false }: {
  token: string | null | undefined; id?: string; reviewing?: boolean; queue?: OfflineQueue;
}) {
  const focused = useIsFocused();
  const router = useRouter();
  const offline = useQueueSnapshot(queue);
  const waiting = offline.waiting.some((entry) => entry.kind === 'markDone' && entry.target === id);
  const sent = offline.sent.find((entry) => entry.kind === 'markDone' && entry.target === id);
  const [result, setResult] = useState<Result>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token || !focused) return;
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
      (error: unknown) => { if (active) setResult({ error: error instanceof ApiError ? error.code : 'unknown', failure: error instanceof ApiError ? error : undefined }); },
    );
    return () => { active = false; };
  }, [id, token, attempt, focused]);

  useEffect(() => {
    if (sent?.kind === 'markDone') setResult({ booking: sent.booking });
  }, [sent]);

  const displayed = result && 'booking' in result ? result.booking : undefined;
  // An opened booking brings up the side the person has in it.
  const { setSide } = useMe();
  const openedRole = displayed?.role;
  useEffect(() => { if (openedRole) setSide(openedRole); }, [openedRole, setSide]);
  const reviewDeadline = displayed?.status === 'completed' ? displayed.review?.window_ends_at : null;
  const [, updateReviewTime] = useState(0);
  useEffect(() => {
    if (!reviewDeadline || Date.parse(reviewDeadline) <= Date.now()) return;
    return watchPaymentWindow(reviewDeadline, () => updateReviewTime((tick) => tick + 1));
  }, [reviewDeadline]);

  // Poll until my review is published, including after the deadline while the hourly sweep catches up.
  const refreshReview = reviewing && !!displayed?.review?.mine && !displayed.review.mine.visible
    && !displayed.review.theirs;
  const refreshPayout = displayed && (isBookingDisputable(displayed.status) || displayed.payout_status === 'pending'
    || displayed.status === 'awaiting_payment');
  useEffect(() => {
    if (!id || !token || (!refreshPayout && !refreshReview) || !focused) return;
    let active = true;
    const timer = setInterval(() => {
      void getBooking({ baseUrl: apiBaseUrl, getToken: () => token }, id).then((booking) => {
        if (!active) return;
        setResult((current) => current && 'booking' in current && (
          isBookingDisputable(current.booking.status) || current.booking.payout_status === 'pending'
          || current.booking.status === 'awaiting_payment'
          || (refreshReview && booking.review?.mine && !current.booking.review?.theirs)
        ) ? { booking } : current);
      }).catch(() => {});
    }, PAYOUT_SWEEP_SECONDS * 1000);
    return () => { active = false; clearInterval(timer); };
  }, [id, token, refreshPayout, refreshReview, focused]);

  const error = token === null ? 'unauthenticated' : result && 'error' in result ? result.error : undefined;
  const retry = error && !['unauthenticated', 'permission_denied', 'id_not_verified', 'not_found'].includes(error);

  return (
    <Screen tab={id === undefined}>
      <PageScroll style={{ paddingBottom: space[6] }}>
        {id !== undefined && (
          <View style={{ alignSelf: 'flex-start' }}>
            <Button quiet label={reviewing ? t.backToBooking : t.title} onPress={() => reviewing
              ? router.dismissTo({ pathname: '/bookings/[id]', params: { id } })
              : router.dismissTo('/bookings')} />
          </View>
        )}
        {error || !result ? (
          <>
            <Title>{reviewing ? en.bookingReview.title : id === undefined ? t.title : t.detail}</Title>
            {error
              ? error === 'id_not_verified' ? <NotVerified /> : <RequestState error={result && 'error' in result ? result.failure ?? error : error} fallback={error === 'not_found' ? t.missing : undefined} />
              : <LoadingState label={id === undefined ? t.loading : t.loadingDetail} />}
            {retry && <Button label={t.retry} onPress={() => { setResult(undefined); setAttempt(attempt + 1); }} />}
          </>
        ) : 'booking' in result && token ? (reviewing
          ? <BookingReview booking={result.booking} token={token} onChange={(booking) => setResult({ booking })}
              onRefresh={() => setAttempt((current) => current + 1)} />
          : <BookingDetail booking={result.booking} token={token} queue={queue} waiting={waiting} onChange={(booking) => setResult({ booking })} />)
          : 'bookings' in result && <BookingList bookings={result.bookings} availableRoles={result.availableRoles} />}
      </PageScroll>
    </Screen>
  );
}

export function MyBookingsPage() {
  const { token } = useSession();
  return <BookingRead key={token} token={token} />;
}

export function BookingDetailPage() {
  const { token, offlineQueue } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  return <BookingRead key={`${id}:${token}`} id={id} token={token} queue={offlineQueue} />;
}

export function BookingReviewPage() {
  const { token } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  return <BookingRead key={`${id}:${token}`} id={id} token={token} reviewing />;
}
