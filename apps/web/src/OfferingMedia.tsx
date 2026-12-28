'use client';

import {
  ApiError,
  canSendAgain,
  deleteOfferingMedia,
  newIdempotencyKey,
  uploadOfferingMedia,
  type ClientOptions,
} from '@jeeker/api-client';
import { radius, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import {
  OFFERING_CLIP_MAX_BYTES,
  OFFERING_CLIP_MAX_SECONDS,
  OFFERING_MEDIA_MAX_ITEMS,
  OFFERING_PHOTO_JPEG_QUALITY,
  OFFERING_PHOTO_MAX_BYTES,
  OFFERING_PHOTO_MAX_SIDE,
  type OfferingMedia,
} from '@jeeker/shared';
import { useRef, useState, type CSSProperties } from 'react';

import { LoadingState } from './components/ScreenState';
import { Body, Button, c, ErrorText, text } from './signin/ui';

const t = en.offeringMedia;
const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];
const clipTypes = ['video/mp4', 'video/quicktime'];
const previewStyle: CSSProperties = {
  display: 'block',
  width: '100%',
  aspectRatio: '4 / 3',
  objectFit: 'contain',
  borderRadius: radius.md,
  backgroundColor: c('surface'),
};

function Preview({ item, label }: { item: OfferingMedia; label: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Body>{item.kind === 'photo' ? t.loadFailed : t.playFailed}</Body>;
  return item.kind === 'photo' ? (
    <img src={item.url} alt={label} loading="lazy" style={previewStyle} onError={() => setFailed(true)} />
  ) : (
    <video src={item.url} aria-label={label} controls preload="metadata" playsInline
      style={previewStyle} onError={() => setFailed(true)} />
  );
}

export function OfferingMediaGrid({
  items, onRemove, busy,
}: {
  items: OfferingMedia[];
  onRemove?(id: string): void;
  busy?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <ul style={{
      display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: space[2],
      margin: 0, padding: 0, listStyle: 'none',
    }}>
      {items.map((item, index) => {
        const label = t[item.kind].replace('{number}', String(index + 1));
        return (
          <li key={item.id}>
            <Preview key={item.url} item={item} label={label} />
            {onRemove && (
              <Button action="write" quiet label={t.remove} accessibleLabel={t.removeLabel.replace('{item}', label)}
                disabled={busy} onClick={() => onRemove(item.id)} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

async function compressPhoto(file: File) {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, OFFERING_PHOTO_MAX_SIDE / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Canvas unavailable.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', OFFERING_PHOTO_JPEG_QUALITY));
  } finally {
    image.close();
  }
}

async function clipDuration(file: File) {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  video.preload = 'metadata';
  try {
    return await new Promise<number>((resolve) => {
      video.onloadedmetadata = () => resolve(video.duration);
      video.onerror = () => resolve(NaN);
      video.src = url;
    });
  } finally {
    video.onloadedmetadata = null;
    video.onerror = null;
    video.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

type Upload = { file: Blob; contentType: string; key: string };

function problemFor(error: unknown) {
  if (!(error instanceof ApiError)) return t.failed;
  if (error.code === 'network_error') return t.offline;
  if (error.code === 'rate_limited') return errorText(error.code);
  if (error.code === 'media_limit_reached') return t.limit;
  if (error.details?.field === 'clip_duration') {
    return t.tooLong.replace('{seconds}', String(OFFERING_CLIP_MAX_SECONDS));
  }
  if (error.status === 413) return t.tooLarge;
  if (error.status === 415) return t.wrongType;
  return t.failed;
}

export function OfferingMediaEditor({
  client, categoryId, initial,
}: {
  client: ClientOptions;
  categoryId: string;
  initial: OfferingMedia[];
}) {
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState<'preparing' | 'uploading' | 'removing'>();
  const [problem, setProblem] = useState<string>();
  const [pending, setPending] = useState<Upload>();
  const photoInput = useRef<HTMLInputElement>(null);
  const clipInput = useRef<HTMLInputElement>(null);
  const removal = useRef<{ id: string; key: string }>(undefined);
  const full = items.length >= OFFERING_MEDIA_MAX_ITEMS;

  async function upload(next: Upload) {
    setBusy('uploading');
    setProblem(undefined);
    try {
      const item = await uploadOfferingMedia(client, categoryId, next.file, next.contentType, next.key);
      setItems((current) => [...current, item]);
      setPending(undefined);
    } catch (error) {
      setProblem(problemFor(error));
      setPending(error instanceof ApiError && canSendAgain(error) ? next : undefined);
    } finally {
      setBusy(undefined);
    }
  }

  async function prepare(input: HTMLInputElement, kind: OfferingMedia['kind']) {
    const file = input.files?.[0];
    input.value = '';
    if (!file || full || busy) return;
    setPending(undefined);
    setProblem(undefined);
    setBusy('preparing');
    try {
      if (kind === 'photo') {
        if (file.type && !photoTypes.includes(file.type)) return setProblem(t.wrongType);
        const photo = await compressPhoto(file);
        if (!photo) return setProblem(t.wrongType);
        if (photo.size > OFFERING_PHOTO_MAX_BYTES) return setProblem(t.tooLarge);
        await upload({ file: photo, contentType: 'image/jpeg', key: newIdempotencyKey() });
      } else {
        const contentType = file.type || (/\.mov$/i.test(file.name) ? 'video/quicktime'
          : /\.mp4$/i.test(file.name) ? 'video/mp4' : '');
        if (!clipTypes.includes(contentType)) return setProblem(t.wrongType);
        if (file.size > OFFERING_CLIP_MAX_BYTES) return setProblem(t.tooLarge);
        const duration = await clipDuration(file);
        if (!Number.isFinite(duration) || duration <= 0) return setProblem(t.wrongType);
        if (duration > OFFERING_CLIP_MAX_SECONDS) {
          return setProblem(t.tooLong.replace('{seconds}', String(OFFERING_CLIP_MAX_SECONDS)));
        }
        await upload({ file, contentType, key: newIdempotencyKey() });
      }
    } catch {
      setProblem(t.wrongType);
    } finally {
      setBusy(undefined);
    }
  }

  async function remove(id: string) {
    if (busy || !window.confirm(t.confirm)) return;
    if (removal.current?.id !== id) removal.current = { id, key: newIdempotencyKey() };
    setBusy('removing');
    setProblem(undefined);
    try {
      await deleteOfferingMedia(client, categoryId, id, removal.current.key);
      setItems((current) => current.filter((item) => item.id !== id));
      removal.current = undefined;
    } catch (error) {
      setProblem(problemFor(error));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section style={{ display: 'grid', gap: space[2] }}>
      <h2 style={{ ...text(type.title3), margin: 0 }}>{t.title}</h2>
      <Body>{t.count.replace('{count}', String(items.length)).replace('{max}', String(OFFERING_MEDIA_MAX_ITEMS))}</Body>
      {items.length === 0 && <Body>{t.empty}</Body>}
      <OfferingMediaGrid items={items} busy={Boolean(busy)} onRemove={(id) => void remove(id)} />
      <input ref={photoInput} type="file" accept={photoTypes.join(',')} hidden
        onChange={(event) => void prepare(event.currentTarget, 'photo')} />
      <input ref={clipInput} type="file" accept={clipTypes.join(',')} hidden
        onChange={(event) => void prepare(event.currentTarget, 'clip')} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[2] }}>
        <Button action="write" quiet label={t.addPhoto} disabled={full || Boolean(busy)} onClick={() => photoInput.current?.click()} />
        <Button action="write" quiet label={t.addClip} disabled={full || Boolean(busy)} onClick={() => clipInput.current?.click()} />
      </div>
      {busy && <LoadingState label={t[busy]} rows={1} />}
      <ErrorText>{problem}</ErrorText>
      {pending && <Button action="write" quiet label={t.retry} disabled={full || Boolean(busy)} onClick={() => void upload(pending)} />}
    </section>
  );
}
