import { ApiError, newIdempotencyKey } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { ID_DOCUMENT_MAX_BYTES, ID_DOCUMENT_MAX_SIDE } from '@jeeker/shared';
import { File, Paths } from 'expo-file-system';
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync } from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { LoadingState } from './components/ScreenState';
import { compressPhoto } from './compressPhoto';
import { Body, Button, ErrorText } from './signin/ui';

const t = en.verifyId;
type Upload = { image: ArrayBuffer; key: string };

function removePickerCopy(uri?: string) {
  if (!uri || !uri.startsWith(`${Paths.cache.uri.replace(/\/$/, '')}/`)) return;
  try {
    new File(uri).delete();
  } catch {
    // The file may already have been evicted from the system cache.
  }
}

export function PrivateImageUpload({ copy, rejected, onUpload, onConflict, errorText }: {
  copy: Pick<typeof t, 'hint' | 'upload' | 'preparing' | 'uploading' | 'tooLarge'>;
  rejected: boolean;
  onUpload(image: ArrayBuffer, key: string): Promise<void>;
  onConflict(code: string): boolean;
  errorText(code: string): string;
}) {
  const [uploadError, setUploadError] = useState<string>();
  const [busy, setBusy] = useState<'preparing' | 'uploading'>();
  const [retryUpload, setRetryUpload] = useState<Upload>();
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

  async function pick(camera: boolean) {
    setBusy('preparing');
    setUploadError(undefined);
    let source: string | undefined;
    let converted: File | null = null;
    try {
      if (camera && !(await requestCameraPermissionsAsync()).granted) return setUploadError(t.cameraDenied);
      // The system picker only grants access to the selected photo.
      const selection = await (camera ? launchCameraAsync : launchImageLibraryAsync)({ mediaTypes: ['images'] });
      if (selection.canceled) return;
      source = selection.assets[0]?.uri;
      if (!source) return setUploadError(t.badImage);
      if (!mounted.current) return;
      converted = await compressPhoto(source, ID_DOCUMENT_MAX_SIDE);
      if (!converted) return setUploadError(t.badImage);
      if (converted.size > ID_DOCUMENT_MAX_BYTES) return setUploadError(copy.tooLarge);
      const image = await converted.arrayBuffer();
      if (!mounted.current) return;
      setRetryUpload(undefined);
      return { image, key: newIdempotencyKey() };
    } catch {
      setUploadError(t.pickerFailed);
    } finally {
      removePickerCopy(converted?.uri);
      removePickerCopy(source);
      setBusy(undefined);
    }
  }

  async function pickAndUpload(camera: boolean) {
    const selection = await pick(camera);
    if (selection && mounted.current) await upload(selection);
  }

  return (
    <>
      <Body>{copy.hint}</Body>
      {busy && <LoadingState label={copy[busy]} rows={1} />}
      <ErrorText>{uploadError}</ErrorText>
      {retryUpload && <Button action="write" label={t.retry} disabled={!!busy} onPress={() => void upload(retryUpload)} />}
      <Button action="write" label={rejected ? t.uploadAgain : copy.upload} disabled={!!busy} onPress={() => void pickAndUpload(false)} />
      {Platform.OS !== 'web' && <Button action="write" quiet label={t.camera} disabled={!!busy} onPress={() => void pickAndUpload(true)} />}
    </>
  );
}
