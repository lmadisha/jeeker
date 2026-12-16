import { ApiError, newIdempotencyKey, submitBookingReview } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, reviewPending, reviewStars } from '@jeeker/i18n';
import { bookingReviewState, formatJobStart, REVIEW_COMMENT_MAX_CHARS, type Booking } from '@jeeker/shared';
import { useId, useRef, useState } from 'react';

import { LoadingState, RequestState, NotAllowedState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { Body, Button, c, text, TextArea, Title } from './signin/ui';

const t = en.bookingReview;

export function BookingReview({ booking, token, onChange, onRefresh }: {
  booking: Booking;
  token: string;
  onChange: (booking: Booking) => void;
  onRefresh: () => void;
}) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | ApiError>();
  const sendingRef = useRef(false);
  const request = useRef<{ stars: number; comment: string; key: string }>(null);
  const counterId = useId();
  const state = bookingReviewState(booking, Date.now());
  const { mine, theirs, window_ends_at } = booking.review ?? {};
  const count = [...comment].length;

  async function submit() {
    if (sendingRef.current || !stars || count > REVIEW_COMMENT_MAX_CHARS) return;
    sendingRef.current = true;
    setSending(true);
    setError(undefined);
    const trimmed = comment.trim();
    if (request.current?.stars !== stars || request.current.comment !== trimmed) {
      request.current = { stars, comment: trimmed, key: newIdempotencyKey() };
    }
    const input = { stars, ...(trimmed && { comment: trimmed }) };
    try {
      const review = await submitBookingReview({ baseUrl: apiBaseUrl, getToken: () => token }, booking.id, input, request.current.key);
      onChange({ ...booking, review: { ...booking.review, mine: review } });
      if (review.visible) onRefresh();
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : 'unknown';
      setError(failure instanceof ApiError ? failure : code);
      if (code === 'already_reviewed' || code === 'not_reviewable') onRefresh();
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  return (
    <>
      <Title>{t.title}</Title>
      {state === 'unavailable' && <NotAllowedState message={t.unavailable} retry={onRefresh} />}
      {state === 'closed' && <NotAllowedState message={mine ? t.closedPrivate : t.closed} href="/bookings" label={en.screenState.viewBookings} />}
      {state === 'pending' && window_ends_at && (
        <div role="status"><Body>{reviewPending(booking.other_party.first_name, formatJobStart(window_ends_at))}</Body></div>
      )}
      {state === 'published' && <div role="status"><Body>{t.published}</Body></div>}
      {[{ label: t.mine, review: mine }, { label: t.theirs, review: theirs?.visible ? theirs : null }].map(({ label, review }) =>
        review && (
          <section key={label} style={{ display: 'grid', gap: space[1] }}>
            <h2 style={{ ...text(type.label), margin: 0 }}>{label}</h2>
            <Body>{reviewStars(review.stars)}</Body>
            {review.comment && <Body>{review.comment}</Body>}
          </section>
        ),
      )}
      {error && <RequestState error={error} retry={state === 'open' ? () => void submit() : onRefresh} />}
      {sending && <LoadingState label={t.submitting} rows={1} />}
      {state === 'open' && (
        <form style={{ display: 'grid', gap: space[4] }} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <fieldset role="radiogroup" aria-label={t.rating} disabled={sending}
            style={{ border: 0, minWidth: 0, padding: 0, margin: 0 }}>
            <legend style={text(type.label)}>{t.rating}</legend>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[1], marginTop: space[2] }}>
              {[1, 2, 3, 4, 5].map((value) => (
                <label key={value} style={{
                  ...text(type.title3), display: 'grid', placeItems: 'center', position: 'relative',
                  minWidth: size.touchMin, minHeight: size.touchMin, borderRadius: radius.md,
                  border: `1px solid ${c(value === stars ? 'action' : 'interactiveBoundary')}`,
                  color: c(value <= stars ? 'link' : 'text'),
                }}>
                  <input type="radio" name="stars" value={value} checked={stars === value}
                    aria-label={reviewStars(value)} onChange={() => setStars(value)} className="jk-input"
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', margin: 0, appearance: 'none', borderRadius: radius.md, cursor: 'pointer' }} />
                  <span aria-hidden="true">{value <= stars ? '★' : '☆'}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <TextArea label={t.comment} value={comment} disabled={sending} aria-describedby={counterId}
            onChange={(event) => setComment([...event.target.value].slice(0, REVIEW_COMMENT_MAX_CHARS).join(''))} />
          <div id={counterId}><Body>{t.counter.replace('{count}', String(count)).replace('{max}', String(REVIEW_COMMENT_MAX_CHARS))}</Body></div>
          <Button action="write" submit label={sending ? t.submitting : t.submit} disabled={sending || !stars} />
        </form>
      )}
    </>
  );
}
