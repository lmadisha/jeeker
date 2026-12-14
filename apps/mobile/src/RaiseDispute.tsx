import { ApiError, getBooking, newIdempotencyKey, raiseDispute, uploadDisputePhoto } from '@jeeker/api-client';
import { radius, space } from '@jeeker/design-tokens';
import { disputeErrorText, en, errorText } from '@jeeker/i18n';
import {
  DISPUTE_PHOTO_MAX_COUNT, DISPUTE_REASON_MAX_CHARS, DISPUTE_REASON_MIN_CHARS, isBookingDisputable,
  type Booking,
} from '@jeeker/shared';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, ScrollView, View } from 'react-native';

import { LoadingState, NotAllowedState } from './components/ScreenState';
import { compressPhoto } from './compressPhoto';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, ErrorText, Field, Screen, Title } from './signin/ui';

const t = en.dispute;
type Photo = { file: NonNullable<Awaited<ReturnType<typeof compressPhoto>>>; uploadKey: string; storedKey?: string };

function DisputeForm({ id, token }: { id: string; token: string | null | undefined }) {
  const router = useRouter();
  const [result, setResult] = useState<Booking | string>();
  const [attempt, setAttempt] = useState(0);
  const [reason, setReason] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [submitKey, setSubmitKey] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const inFlight = useRef(false);

  useEffect(() => {
    if (!token) return;
    let active = true;
    void getBooking({ baseUrl: apiBaseUrl, getToken: () => token }, id).then(
      (booking) => { if (active) setResult(booking); },
      (failure: unknown) => { if (active) setResult(failure instanceof ApiError ? failure.code : 'unknown'); },
    );
    return () => { active = false; };
  }, [id, token, attempt]);

  async function pickPhoto() {
    if (inFlight.current || photos.length >= DISPUTE_PHOTO_MAX_COUNT) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const picked = await launchImageLibraryAsync({ mediaTypes: ['images'] });
      const asset = picked.assets?.[0];
      if (!asset) return;
      const file = await compressPhoto(asset.uri);
      if (!file) setError(t.photoFailed);
      else setPhotos([...photos, { file, uploadKey: newIdempotencyKey() }]);
    } catch {
      setError(t.photoFailed);
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  async function submit() {
    if (!token || !submitKey || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    const client = { baseUrl: apiBaseUrl, getToken: () => token };
    try {
      const keys: string[] = [];
      for (const photo of photos) {
        photo.storedKey ??= (await uploadDisputePhoto(client, id, photo.file, 'image/jpeg', photo.uploadKey)).key;
        keys.push(photo.storedKey);
      }
      await raiseDispute(client, id, { reason: reason.trim(), photos: keys }, submitKey);
      setResult('already_disputed');
      setSubmitKey(undefined);
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : 'unknown';
      if (code === 'already_disputed' || code === 'not_disputable') {
        setResult(code);
        setSubmitKey(undefined);
      } else {
        setError(disputeErrorText(code, failure instanceof ApiError ? failure.details?.field : undefined));
      }
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  const count = [...reason].length;
  const valid = [...reason.trim()].length >= DISPUTE_REASON_MIN_CHARS && count <= DISPUTE_REASON_MAX_CHARS;
  const failure = token === null ? 'unauthenticated' : typeof result === 'string' ? result : undefined;
  const photoCount = t.photoCount.replace('{count}', String(photos.length)).replace('{max}', String(DISPUTE_PHOTO_MAX_COUNT));
  return (
    <Screen>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space[4], paddingBottom: space[6] }}>
        <Button quiet label={en.bookings.backToBooking} disabled={busy}
          onPress={() => router.dismissTo({ pathname: '/bookings/[id]', params: { id } })} />
        {failure || !result || typeof result === 'string' || !isBookingDisputable(result.status) ? (
          <>
            <Title>{t.title}</Title>
            {failure === 'already_disputed' || (typeof result === 'object' && result.status === 'disputed')
              ? <Body live>{t.open}</Body>
              : failure ? <ErrorText>{failure === 'not_disputable' || failure === 'not_found'
                ? disputeErrorText(failure) : errorText(failure)}</ErrorText>
                : result ? <NotAllowedState message={t.unavailable} href="/bookings" label={en.screenState.viewBookings} /> : <LoadingState label={en.bookings.loadingDetail} />}
            {failure && !['unauthenticated', 'permission_denied', 'not_found', 'not_disputable', 'already_disputed'].includes(failure) &&
              <Button label={en.bookings.retry} onPress={() => { setResult(undefined); setAttempt(attempt + 1); }} />}
          </>
        ) : submitKey ? (
          <>
            <Title>{t.confirmTitle}</Title>
            <Body live>{t.freeze}</Body>
            <Body>{reason.trim()}</Body>
            <Body>{photoCount}</Body>
            <ErrorText>{error}</ErrorText>
            {busy && <LoadingState label={t.submitting} rows={1} />}
          <Button action="write" label={busy ? t.submitting : t.submit} disabled={busy} onPress={() => void submit()} />
            <Button quiet label={t.edit} disabled={busy} onPress={() => { setSubmitKey(undefined); setError(undefined); }} />
          </>
        ) : (
          <>
            <Title>{t.title}</Title>
            <Field multiline label={t.reason} hint={t.reasonHint.replace('{min}', String(DISPUTE_REASON_MIN_CHARS))}
              value={reason} onChangeText={(value) => {
                if ([...value].length <= DISPUTE_REASON_MAX_CHARS) setReason(value);
              }} style={{ minHeight: space[16], textAlignVertical: 'top', paddingVertical: space[3] }} />
            <Body>{t.counter.replace('{count}', String(count)).replace('{max}', String(DISPUTE_REASON_MAX_CHARS))}</Body>
            <Body>{t.photos}</Body>
            <Body>{photoCount}</Body>
            <Button quiet label={t.addPhotos} disabled={busy || photos.length >= DISPUTE_PHOTO_MAX_COUNT}
              onPress={() => void pickPhoto()} />
            {photos.map((photo, index) => (
              <View key={photo.uploadKey} style={{ gap: space[2] }}>
                <Image source={{ uri: photo.file.uri }} accessible accessibilityRole="image" accessibilityLabel={t.photo.replace('{number}', String(index + 1))}
                  style={{ width: space[16], height: space[16], borderRadius: radius.sm }} />
                <Button quiet label={t.removePhoto.replace('{number}', String(index + 1))} disabled={busy}
                  onPress={() => { setPhotos(photos.filter((item) => item !== photo)); setError(undefined); }} />
              </View>
            ))}
            <ErrorText>{error}</ErrorText>
            <Button label={t.review} disabled={!valid || busy} onPress={() => { setError(undefined); setSubmitKey(newIdempotencyKey()); }} />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

export default function RaiseDisputePage() {
  const { token } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  return <DisputeForm key={`${id}:${token}`} id={id} token={token} />;
}
