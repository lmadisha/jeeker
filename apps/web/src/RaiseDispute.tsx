'use client';

import { ApiError, getBooking, newIdempotencyKey, raiseDispute, uploadDisputePhoto } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { disputeErrorText, en, errorText } from '@jeeker/i18n';
import {
  DISPUTE_PHOTO_MAX_COUNT, DISPUTE_REASON_MAX_CHARS, DISPUTE_REASON_MIN_CHARS, isBookingDisputable,
  type Booking,
} from '@jeeker/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';

import { LoadingState, NotAllowedState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, TextArea, Title } from './signin/ui';

const t = en.dispute;
type Photo = { file: File; uploadKey: string; storedKey?: string };

function DisputeForm({ id, token }: { id: string; token: string | null | undefined }) {
  const [result, setResult] = useState<Booking | string>();
  const [attempt, setAttempt] = useState(0);
  const [reason, setReason] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [submitKey, setSubmitKey] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const inFlight = useRef(false);
  const heading = useRef<HTMLDivElement>(null);
  const counter = useId();

  useEffect(() => {
    if (!token) return;
    let active = true;
    void getBooking({ baseUrl: apiBaseUrl, getToken: () => token }, id).then(
      (booking) => { if (active) setResult(booking); },
      (failure: unknown) => { if (active) setResult(failure instanceof ApiError ? failure.code : 'unknown'); },
    );
    return () => { active = false; };
  }, [id, token, attempt]);

  useEffect(() => { if (submitKey) heading.current?.focus(); }, [submitKey]);

  function addFiles(files: File[]) {
    if (photos.length + files.length > DISPUTE_PHOTO_MAX_COUNT) {
      setError(t.photoLimit.replace('{max}', String(DISPUTE_PHOTO_MAX_COUNT)));
      return;
    }
    setPhotos([...photos, ...files.map((file) => ({ file, uploadKey: newIdempotencyKey() }))]);
    setError(undefined);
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
        photo.storedKey ??= (await uploadDisputePhoto(client, id, photo.file, photo.file.type, photo.uploadKey)).key;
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
  return (
    <Screen>
      <Link href={`/bookings/${id}`} className="jk-btn" style={{
        ...text(type.button), display: 'inline-flex', alignItems: 'center', minHeight: size.touchMin, color: c('link'),
      }}>{en.bookings.backToBooking}</Link>
      {failure || !result || typeof result === 'string' || !isBookingDisputable(result.status) ? (
        <>
          <Title>{t.title}</Title>
          {failure === 'already_disputed' || (typeof result === 'object' && result.status === 'disputed')
            ? <div role="status"><Body>{t.open}</Body></div>
            : failure ? <ErrorText>{failure === 'not_disputable' || failure === 'not_found'
              ? disputeErrorText(failure) : errorText(failure)}</ErrorText>
              : result ? <NotAllowedState message={t.unavailable} href="/bookings" label={en.screenState.viewBookings} /> : <LoadingState label={en.bookings.loadingDetail} />}
          {failure && !['unauthenticated', 'permission_denied', 'not_found', 'not_disputable', 'already_disputed'].includes(failure) &&
            <Button label={en.bookings.retry} onClick={() => { setResult(undefined); setAttempt(attempt + 1); }} />}
        </>
      ) : submitKey ? (
        <>
          <div tabIndex={-1} ref={heading}><Title>{t.confirmTitle}</Title></div>
          <Body>{t.freeze}</Body>
          <Body>{reason.trim()}</Body>
          <Body>{t.photoCount.replace('{count}', String(photos.length)).replace('{max}', String(DISPUTE_PHOTO_MAX_COUNT))}</Body>
          <ErrorText>{error}</ErrorText>
          {busy && <LoadingState label={t.submitting} rows={1} />}
          <Button action="write" label={busy ? t.submitting : t.submit} disabled={busy} onClick={() => void submit()} />
          <Button quiet label={t.edit} disabled={busy} onClick={() => { setSubmitKey(undefined); setError(undefined); }} />
        </>
      ) : (
        <>
          <Title>{t.title}</Title>
          <TextArea label={t.reason} aria-describedby={counter} value={reason} onChange={(event) => {
            const value = event.currentTarget.value;
            if ([...value].length <= DISPUTE_REASON_MAX_CHARS) setReason(value);
          }} />
          <div id={counter}>
            <Body>{t.reasonHint.replace('{min}', String(DISPUTE_REASON_MIN_CHARS))}</Body>
            <Body>{t.counter.replace('{count}', String(count)).replace('{max}', String(DISPUTE_REASON_MAX_CHARS))}</Body>
          </div>
          <label style={{ ...text(type.label), display: 'grid', gap: space[2] }}>
            {t.photos}
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple
              disabled={photos.length >= DISPUTE_PHOTO_MAX_COUNT} style={{ minHeight: size.touchMin }}
              onChange={(event) => {
                addFiles(Array.from(event.currentTarget.files ?? []));
                event.currentTarget.value = '';
              }} />
          </label>
          <Body>{t.photoCount.replace('{count}', String(photos.length)).replace('{max}', String(DISPUTE_PHOTO_MAX_COUNT))}</Body>
          {photos.map((photo, index) => (
            <div key={photo.uploadKey}>
              <Body>{photo.file.name}</Body>
              <Button quiet label={t.removePhoto.replace('{number}', String(index + 1))}
                onClick={() => { setPhotos(photos.filter((item) => item !== photo)); setError(undefined); }} />
            </div>
          ))}
          <ErrorText>{error}</ErrorText>
          <Button label={t.review} disabled={!valid} onClick={() => { setError(undefined); setSubmitKey(newIdempotencyKey()); }} />
        </>
      )}
    </Screen>
  );
}

export default function RaiseDisputePage() {
  const { token } = useSession();
  const { id } = useParams<{ id: string }>();
  return <DisputeForm key={`${id}:${token}`} id={id} token={token} />;
}
