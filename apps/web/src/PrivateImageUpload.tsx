'use client';

import { ApiError, newIdempotencyKey } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { ID_DOCUMENT_MAX_BYTES, ID_DOCUMENT_MAX_SIDE } from '@jeeker/shared';
import { useEffect, useRef, useState } from 'react';

import { LoadingState } from './components/ScreenState';
import { compressPhoto } from './BasicDetails';
import { Body, Button, ErrorText } from './signin/ui';

const t = en.verifyId;
const imageTypes = 'image/jpeg,image/png,image/webp';
type Upload = { image: Blob; key: string };

export function PrivateImageUpload({ copy, rejected, onUpload, onConflict, errorText }: {
  copy: Pick<typeof t, 'hint' | 'upload' | 'preparing' | 'uploading' | 'tooLarge'>;
  rejected: boolean;
  onUpload(image: Blob, key: string): Promise<void>;
  onConflict(code: string): boolean;
  errorText(code: string): string;
}) {
  const [uploadError, setUploadError] = useState<string>();
  const [busy, setBusy] = useState<'preparing' | 'uploading'>();
  const [retryUpload, setRetryUpload] = useState<Upload>();
  const picker = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function upload(selection: Upload) {
    setBusy('uploading');
    setUploadError(undefined);
    try {
      await onUpload(selection.image, selection.key);
      setRetryUpload(undefined);
    } catch (error) {
      if (!mounted.current) return;
      const code = error instanceof ApiError ? error.code : '';
      setRetryUpload(error instanceof ApiError && (error.status === 0 || error.status >= 500) ? selection : undefined);
      if (!onConflict(code)) setUploadError(errorText(code));
    } finally {
      setBusy(undefined);
    }
  }

  async function pick(file: File) {
    setBusy('preparing');
    setUploadError(undefined);
    setRetryUpload(undefined);
    try {
      const bitmap = await createImageBitmap(file);
      let image: Blob;
      try {
        image = await compressPhoto(bitmap, ID_DOCUMENT_MAX_SIDE);
      } finally {
        bitmap.close();
      }
      if (!mounted.current) return;
      if (image.size > ID_DOCUMENT_MAX_BYTES) return setUploadError(copy.tooLarge);
      await upload({ image, key: newIdempotencyKey() });
    } catch {
      setUploadError(t.badImage);
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <>
      <Body>{copy.hint}</Body>
      {busy && <LoadingState label={copy[busy]} rows={1} />}
      <ErrorText>{uploadError}</ErrorText>
      {([picker, camera] as const).map((input) => (
        <input
          key={input === camera ? 'camera' : 'picker'}
          ref={input}
          type="file"
          hidden
          accept={input === camera ? 'image/*' : imageTypes}
          capture={input === camera ? 'environment' : undefined}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file && !busy) void pick(file);
          }}
        />
      ))}
      {retryUpload && <Button action="write" label={t.retry} disabled={!!busy} onClick={() => void upload(retryUpload)} />}
      <Button action="write" label={rejected ? t.uploadAgain : copy.upload} disabled={!!busy} onClick={() => picker.current?.click()} />
      <Button action="write" quiet label={t.camera} disabled={!!busy} onClick={() => camera.current?.click()} />
    </>
  );
}
