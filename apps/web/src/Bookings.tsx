'use client';

import { ApiError, blocksOfflineAction, confirmBooking, getBooking, getMe, listBookings, markDone, newIdempotencyKey, resumeCheckout, uploadProofPhoto, watchPaymentWindow, type OfflineQueue } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { bookingCheckoutErrorText, bookingCompletionErrorText, bookingConfirmErrorText, bookingPaymentTime, bookingReleaseTime, en, errorText } from '@jeeker/i18n';
import {
  AUTO_RELEASE_HOURS, bookingGroup, bookingReviewState, formatJobStart, formatMoney, isBookingDisputable, paymentWindowClosed,
  PAYOUT_SWEEP_SECONDS, PROOF_PHOTO_MAX_COUNT, type Booking, type BookingGroup, type BookingProofPhoto,
  type BookingListItem, type BookingRole,
} from '@jeeker/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';

import PageLink from './components/PageLink';
import { LoadingState, EmptyState, RequestState, NotAllowedState } from './components/ScreenState';
import { BookingReview } from './BookingReview';
import { apiBaseUrl } from './config';
import { useMe } from './me';
import { useOffline } from './connectivity';
import { useQueueSnapshot } from './offline-writes';
import { useSession } from './session';
import { NotVerified } from './NotVerified';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.bookings;
const groups: BookingGroup[] = ['upcoming', 'to_confirm', 'completed', 'disputed'];
const roles: BookingRole[] = ['worker', 'client'];

function ProofPhotos({ photos }: { photos: BookingProofPhoto[] }) {
  if (photos.length === 0) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[2] }}>
      {photos.map(({ id, url }, index) => (
        // Signed URLs are used directly so the web image optimiser never receives them.
        <img key={id} src={url} alt={t.proofPhoto.replace('{number}', String(index + 1))}
          referrerPolicy="no-referrer" style={{
            width: space[16], height: space[16], borderRadius: radius.sm, objectFit: 'cover',
          }} />
      ))}
    </div>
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
  const disableProof = blocksOfflineAction(useOffline(), 'write');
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

  const inputId = useId();
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const [pendingPhoto, setPendingPhoto] = useState<{ file: File; key: string }>();

  function upload(file: File, key: string) {
    return run('upload', async () => {
      const photo = await uploadProofPhoto(client, booking.id, file, file.type, key);
      onChange({ ...booking, proof_photos: [...booking.proof_photos, photo] });
      setPendingPhoto(undefined);
    });
  }

  return (
    <>
      <div tabIndex={-1} ref={heading}><Title>{t.markDone}</Title></div>
      <Body>{t.releaseWindow.replace('{hours}', String(AUTO_RELEASE_HOURS))}</Body>
      <ProofPhotos photos={booking.proof_photos} />
      {full ? <Body>{t.photoLimit.replace('{count}', String(PROOF_PHOTO_MAX_COUNT))}</Body> : (
        <>
          <Body>{t.proofHint.replace('{count}', String(PROOF_PHOTO_MAX_COUNT))}</Body>
          <label htmlFor={inputId} style={text(type.label)}>{t.addProof}</label>
          <input id={inputId} className="jk-btn" type="file" accept="image/jpeg,image/png,image/webp"
            capture="environment" disabled={!!busy || disableProof}
            aria-disabled={disableProof || undefined} aria-describedby={disableProof ? `${inputId}-reason` : undefined} style={{ ...text(type.button), minHeight: size.touchMin, maxWidth: '100%' }}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file || inFlight.current) return;
              const key = newIdempotencyKey();
              setPendingPhoto({ file, key });
              void upload(file, key);
            }} />
          {disableProof && <span id={`${inputId}-reason`}>{en.screenState.offlineWrite}</span>}
          {pendingPhoto && error && (
            <Button action="write" quiet label={t.retry} disabled={!!busy} onClick={() => void upload(pendingPhoto.file, pendingPhoto.key)} />
          )}
        </>
      )}
      {busy === 'confirm' && <LoadingState label={t.confirmingDone} rows={1} />}
      {busy === 'upload' && <LoadingState label={t.proofUploading} />}
      {error && <ErrorText>{error}</ErrorText>}
      <Button action="markDone" label={busy === 'confirm' ? t.confirmingDone : t.confirmDone} disabled={!!busy} onClick={() => void confirm()} />
      <Button quiet label={t.backToBooking} disabled={!!busy} onClick={onBack} />
    </>
  );
}

function BookingDetail({ booking, token, queue, waiting, onChange }: {
  booking: Booking; token: string; onChange: (booking: Booking) => void;
  queue?: OfflineQueue; waiting: boolean;
}) {
  const offline = useOffline();
  const [completing, setCompleting] = useState(false);
  const [completionKey] = useState(newIdempotencyKey);
  const [, updateTime] = useState(0);
  const startsAt = Date.parse(booking.job.starts_at);
  const started = Date.now() >= startsAt;
  useEffect(() => {
    if (started || booking.role !== 'worker' || booking.status !== 'funded') return;
    const timeout = setTimeout(() => updateTime((tick) => tick + 1), Math.min(startsAt - Date.now(), 2_147_483_647));
    return () => clearTimeout(timeout);
  });
  const [sending, setSending] = useState(false);
  const router = useRouter();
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
  const inFlight = useRef(false);

  const [confirming, setConfirming] = useState(false);
  const [releaseKey] = useState(newIdempotencyKey);
  const [releasing, setReleasing] = useState(false);
  const [releaseError, setReleaseError] = useState<string>();
  const releasingRef = useRef(false);
  const promptHeading = useRef<HTMLDivElement>(null);
  useEffect(() => { if (confirming) promptHeading.current?.focus(); }, [confirming]);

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
    inFlight.current = true;
    setSending(true);
    setCheckoutError(undefined);
    try {
      const { checkout_url } = await resumeCheckout({ baseUrl: apiBaseUrl, getToken: () => token }, booking.id);
      window.location.assign(checkout_url);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'phone_required' && failure.details?.party !== 'worker') {
        router.push('/add-phone');
      } else setCheckoutError(failure instanceof ApiError ? failure.code : 'unknown');
    } finally {
      inFlight.current = false;
      setSending(false);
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
      {status === 'disputed' && <div role="status"><Body>{en.dispute.open}</Body></div>}
      {isBookingDisputable(status) && (
        <Link href={`/bookings/${booking.id}/dispute`} className="jk-btn" style={{
          ...text(type.button), display: 'inline-flex', alignItems: 'center', minHeight: size.touchMin, color: c('link'),
        }}>{en.dispute.title}</Link>
      )}
      <time dateTime={job.starts_at} style={text(type.bodyLg)}>{formatJobStart(job.starts_at)}</time>
      {job.area && <Body>{job.area}</Body>}
      {other_party.first_name && <Body>{`${t[role === 'client' ? 'worker' : 'client']}: ${other_party.first_name}`}</Body>}
      {role === 'worker' && booking.application_id && <Link href={`/chats/${booking.application_id}`} className="jk-btn" style={{
        ...text(type.button), display: 'inline-flex', alignItems: 'center', minHeight: size.touchMin, color: c('link'),
      }}>{en.chat.message}</Link>}
      {address && !(role === 'worker' && status === 'completed') && <Body>{`${t.address}: ${address}`}</Body>}
      {!offline && contact ? (
        <div>
          <Body>{contact.first_name ? t.contactName.replace('{name}', contact.first_name) : t.contact}</Body>
          <a className="jk-btn" href={`tel:${contact.phone}`} style={{
            ...text(type.bodyLg), color: c('link'), display: 'inline-flex', alignItems: 'center', minHeight: size.touchMin,
          }}>{contact.phone}</a>
        </div>
      ) : <Body>{offline ? t.contactOffline : t.contactPending}</Body>}
      {paid ? <Body>{t.paid.replace('{amount}', formatMoney(booking.price_cents, currency))}</Body> : (
        <dl style={{ ...text(type.bodyLg), margin: 0, display: 'grid', gap: space[2] }}>
          {amounts.map(([label, cents]) => (
            <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: space[3] }}>
              <dt>{label}</dt>
              <dd style={{ margin: 0 }}>{formatMoney(cents, currency)}</dd>
            </div>
          ))}
        </dl>
      )}
      {status === 'marked_done' && booking.auto_release_at && (
        <>
          <Body>{bookingReleaseTime(booking.auto_release_at, Date.now())}</Body>
          {role === 'worker' && <Body>{t.releaseAt.replace('{time}', formatJobStart(booking.auto_release_at))}</Body>}
        </>
      )}
      <ProofPhotos photos={booking.proof_photos} />
      {(reviewState === 'open' || booking.review?.mine || booking.review?.theirs?.visible) && (
        <Link className="jk-btn" href={`/bookings/${booking.id}/review`} style={{
          ...text(type.button), display: 'inline-flex', alignItems: 'center', minHeight: size.touchMin, color: c('link'),
        }}>{reviewState === 'open' ? en.bookingReview.title : en.bookingReview.view}</Link>
      )}
      {reviewState === 'closed' && <Body>{booking.review?.mine ? en.bookingReview.closedPrivate : en.bookingReview.closed}</Body>}
      {booking.payout_status === 'pending' && <Body>{t.payoutPending}</Body>}
      {booking.payout_status === 'failed' && <Body>{t.payoutFailed}</Body>}
      {refreshError && <RequestState error={refreshError} retry={() => void refreshBooking()} />}
      {role === 'client' && status === 'funded' && <NotAllowedState
        message={en.screenState.waitingForCompletion} retry={() => void refreshBooking()} />}
      {role === 'client' && status === 'marked_done' && (confirming
        ? <>
            <div tabIndex={-1} ref={promptHeading}><Body>{t.releasePrompt.replace('{amount}', formatMoney(booking.price_cents, currency))
              .replace('{worker}', other_party.first_name || t.workerFallback)}</Body></div>
            {releasing && <LoadingState label={t.releasingPayment} rows={1} />}
            {releaseError && <ErrorText>{releaseError}</ErrorText>}
            <Button action="write" label={releasing ? t.releasingPayment : t.releasePayment}
              disabled={releasing} onClick={() => void releasePayment()} />
            <Button quiet label={t.backToBooking} disabled={releasing}
              onClick={() => { setConfirming(false); setReleaseError(undefined); }} />
          </>
        : <Button action="write" label={t.confirmDone} onClick={() => setConfirming(true)} />)}
      {canQuoteCancellation && (
        <Link className="jk-btn" href={`/bookings/${booking.id}/cancel`} style={{
          ...text(type.button), display: 'inline-flex', alignItems: 'center',
          minHeight: size.touchMin, color: c('link'), alignSelf: 'flex-start',
        }}>{en.cancellationQuote.action}</Link>
      )}
      {waiting && <div role="status"><Body>{en.offlineQueue.completionWaiting}</Body></div>}
      {role === 'worker' && status === 'funded' && !waiting && (started
        ? <Button action="markDone" label={t.markDone} onClick={() => setCompleting(true)} />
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
            onClick={() => void continuePayment()}
          />
        </>
      )}
    </>
  );
}

function BookingList({ bookings, availableRoles }: { bookings: BookingListItem[]; availableRoles: BookingRole[] }) {
  const [role, setRole] = useState<BookingRole>();
  const { side } = useMe();
  // The person's own choice, else the side they are on.
  const selectedRole = [role, side].find((choice) => choice && availableRoles.includes(choice)) ?? availableRoles[0];
  const [group, setGroup] = useState<BookingGroup>('upcoming');
  const visible = bookings.filter((item) => item.role === selectedRole && bookingGroup(item.status, item.role) === group);

  return (
    <>
      <Title>{t.title}</Title>
      {availableRoles.includes('client') && <PageLink href="/payments">{en.payments.link}</PageLink>}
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
        {visible.length === 0 ? <EmptyState message={t.empty[group]} action={selectedRole === 'worker' ? <Link href="/browse" className="jk-btn" style={{ display: 'inline-grid', alignItems: 'center', minHeight: size.touchMin, color: c('link') }}>{en.screenState.browseJobs}</Link> : <Link href="/jobs" className="jk-btn" style={{ display: 'inline-grid', alignItems: 'center', minHeight: size.touchMin, color: c('link') }}>{en.myJobs.title}</Link>} /> : (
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

type Result = { booking: Booking } | { bookings: BookingListItem[]; availableRoles: BookingRole[] } | { error: string; failure?: ApiError };

function BookingRead({ token, id, queue, reviewing = false }: {
  token: string | null | undefined; id?: string; reviewing?: boolean; queue?: OfflineQueue;
}) {
  const offline = useQueueSnapshot(queue);
  const waiting = offline.waiting.some((entry) => entry.kind === 'markDone' && entry.target === id);
  const sent = offline.sent.find((entry) => entry.kind === 'markDone' && entry.target === id);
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
      (error: unknown) => { if (active) setResult({ error: error instanceof ApiError ? error.code : 'unknown', failure: error instanceof ApiError ? error : undefined }); },
    );
    return () => { active = false; };
  }, [id, token, attempt]);

  useEffect(() => {
    if (sent?.kind === 'markDone') setResult({ booking: sent.booking });
  }, [sent]);

  const displayed = result && 'booking' in result ? result.booking : undefined;
  // Opening a booking brings up the side the person has in it, so that Back leads to a list that has it.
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
    if (!id || !token || (!refreshPayout && !refreshReview)) return;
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
  }, [id, token, refreshPayout, refreshReview]);

  const error = token === null ? 'unauthenticated' : result && 'error' in result ? result.error : undefined;
  const retry = error && !['unauthenticated', 'permission_denied', 'id_not_verified', 'not_found'].includes(error);

  return (
    <Screen>
      {id !== undefined && (
        <PageLink href={reviewing ? `/bookings/${id}` : "/bookings"}>{reviewing ? t.backToBooking : t.title}</PageLink>
      )}
      {error || !result ? (
        <>
          <Title>{reviewing ? en.bookingReview.title : id === undefined ? t.title : t.detail}</Title>
          {error
            ? error === 'id_not_verified' ? <NotVerified /> : <RequestState error={result && 'error' in result ? result.failure ?? error : error} fallback={error === 'not_found' ? t.missing : undefined} />
            : <LoadingState label={id === undefined ? t.loading : t.loadingDetail} />}
          {retry && <Button label={t.retry} onClick={() => { setResult(undefined); setAttempt(attempt + 1); }} />}
        </>
      ) : 'booking' in result && token ? (reviewing
          ? <BookingReview booking={result.booking} token={token} onChange={(booking) => setResult({ booking })}
              onRefresh={() => setAttempt((current) => current + 1)} />
          : <BookingDetail booking={result.booking} token={token} queue={queue} waiting={waiting} onChange={(booking) => setResult({ booking })} />)
        : 'bookings' in result && <BookingList bookings={result.bookings} availableRoles={result.availableRoles} />}
    </Screen>
  );
}

export function MyBookingsPage() {
  const { token } = useSession();
  return <BookingRead key={token} token={token} />;
}

export function BookingDetailPage() {
  const { token, offlineQueue } = useSession();
  const { id } = useParams<{ id: string }>();
  return <BookingRead key={`${id}:${token}`} id={id} token={token} queue={offlineQueue} />;
}

export function BookingReviewPage() {
  const { token } = useSession();
  const { id } = useParams<{ id: string }>();
  return <BookingRead key={`${id}:${token}`} id={id} token={token} reviewing />;
}
