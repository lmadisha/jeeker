import { ApiError, newIdempotencyKey, submitBookingReview } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en, reviewPending, reviewStars } from '@jeeker/i18n';
import { bookingReviewState, formatJobStart, REVIEW_COMMENT_MAX_CHARS, type Booking } from '@jeeker/shared';
import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { LoadingState, RequestState, NotAllowedState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { Body, Button, Field, Title, useTheme } from './signin/ui';

const t = en.bookingReview;

export function BookingReview({ booking, token, onChange, onRefresh }: {
  booking: Booking;
  token: string;
  onChange: (booking: Booking) => void;
  onRefresh: () => void;
}) {
  const { colours } = useTheme();
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | ApiError>();
  const sendingRef = useRef(false);
  const request = useRef<{ stars: number; comment: string; key: string }>(null);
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
        <Body live>{reviewPending(booking.other_party.first_name, formatJobStart(window_ends_at))}</Body>
      )}
      {state === 'published' && <Body live>{t.published}</Body>}
      {[{ label: t.mine, review: mine }, { label: t.theirs, review: theirs?.visible ? theirs : null }].map(({ label, review }) =>
        review && (
          <View key={label} style={{ gap: space[1] }}>
            <Text accessibilityRole="header" style={{ ...type.label, fontFamily: fontFamily.text, color: colours.text }}>{label}</Text>
            <Body>{reviewStars(review.stars)}</Body>
            {review.comment && <Body>{review.comment}</Body>}
          </View>
        ),
      )}
      {error && <RequestState error={error} retry={state === 'open' ? () => void submit() : onRefresh} />}
      {sending && <LoadingState label={t.submitting} rows={1} />}
      {state === 'open' && (
        <>
          <Body secondary={false}>{t.rating}</Body>
          <View accessibilityRole="radiogroup" accessibilityLabel={t.rating}
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[1] }}>
            {[1, 2, 3, 4, 5].map((value) => (
              <Pressable key={value} accessibilityRole="radio" accessibilityLabel={reviewStars(value)}
                accessibilityState={{ checked: value === stars, disabled: sending }} disabled={sending}
                onPress={() => setStars(value)} style={{
                  minWidth: size.touchMin, minHeight: size.touchMin, borderWidth: 1, borderRadius: radius.md,
                  borderColor: value === stars ? colours.action : colours.interactiveBoundary,
                  alignItems: 'center', justifyContent: 'center',
                }}>
                <Text accessible={false} style={{ ...type.title3, color: value <= stars ? colours.link : colours.text }}>
                  {value <= stars ? '★' : '☆'}
                </Text>
              </Pressable>
            ))}
          </View>
          <Field multiline label={t.comment} value={comment} editable={!sending}
            hint={t.counter.replace('{count}', String(count)).replace('{max}', String(REVIEW_COMMENT_MAX_CHARS))}
            onChangeText={(value) => setComment([...value].slice(0, REVIEW_COMMENT_MAX_CHARS).join(''))}
            style={{ minHeight: size.controlLg * 2, paddingVertical: space[3], textAlignVertical: 'top' }} />
          <Button action="write" label={sending ? t.submitting : t.submit} disabled={sending || !stars} onPress={() => void submit()} />
        </>
      )}
    </>
  );
}
