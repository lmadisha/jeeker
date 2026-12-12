import {
  ApiError, getIdDocument, newIdempotencyKey, uploadIdDocument, type ClientOptions,
} from '@jeeker/api-client';
import { radius, space } from '@jeeker/design-tokens';
import { en, idDocumentErrorText } from '@jeeker/i18n';
import { ID_DOCUMENT_MAX_BYTES, ID_DOCUMENT_MAX_SIDE, type IdDocument } from '@jeeker/shared';
import { File, Paths } from 'expo-file-system';
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync } from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, View } from 'react-native';

import { compressPhoto } from './compressPhoto';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, Title, useTheme } from './signin/ui';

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

function VerifyIdView({ client, onHome }: { client: ClientOptions; onHome: () => void }) {
  const { colours } = useTheme();
  const [document, setDocument] = useState<IdDocument | null>();
  const [alreadyVerified, setAlreadyVerified] = useState(false);
  const [check, setCheck] = useState(0);
  const [loadError, setLoadError] = useState<string>();
  const [uploadError, setUploadError] = useState<string>();
  const [busy, setBusy] = useState<'preparing' | 'uploading'>();
  const [retryUpload, setRetryUpload] = useState<Upload>();
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    getIdDocument(client).then(
      ({ idDocument }) => { if (current) setDocument(idDocument); },
      (error: unknown) => {
        if (current) setLoadError(idDocumentErrorText(error instanceof ApiError ? error.code : '', false));
      },
    );
    return () => { current = false; };
  }, [client, check]);

  function refresh() {
    setLoadError(undefined);
    setDocument(undefined);
    setCheck((value) => value + 1);
  }

  async function upload(selection: Upload) {
    setBusy('uploading');
    setUploadError(undefined);
    try {
      const { idDocument } = await uploadIdDocument(client, selection.image, 'image/jpeg', selection.key);
      setDocument(idDocument);
      setRetryUpload(undefined);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : '';
      setRetryUpload(error instanceof ApiError && (error.status === 0 || error.status >= 500) ? selection : undefined);
      if (code === 'id_document_pending') refresh();
      else if (code === 'already_verified') {
        setAlreadyVerified(true);
        refresh();
      } else setUploadError(idDocumentErrorText(code, true));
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
      if (converted.size > ID_DOCUMENT_MAX_BYTES) return setUploadError(t.tooLarge);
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

  const status = alreadyVerified ? 'approved' : document === null ? 'none' : document?.status;
  return (
    <Screen scroll>
      <Title>{t.title}</Title>
      <View style={{ backgroundColor: colours.surface, borderRadius: radius.lg, padding: space[4], gap: space[2] }}>
        {status && <Body live>{t[status]}</Body>}
        {status === 'rejected' && document?.rejectionReason && <Body>{document.rejectionReason}</Body>}
        {!status && !loadError && <Body live>{t.loading}</Body>}
        {busy && <Body live>{t[busy]}</Body>}
      </View>
      <ErrorText>{loadError ?? uploadError}</ErrorText>
      {loadError && <Button label={t.retry} onPress={refresh} />}
      {!loadError && status === 'pending' && <Button label={t.refresh} onPress={refresh} />}
      {(status === 'none' || status === 'rejected') && (
        <>
          <Body>{t.hint}</Body>
          {retryUpload && <Button label={t.retry} disabled={!!busy} onPress={() => void upload(retryUpload)} />}
          <Button label={status === 'rejected' ? t.uploadAgain : t.upload} disabled={!!busy} onPress={() => void pickAndUpload(false)} />
          {Platform.OS !== 'web' && <Button quiet label={t.camera} disabled={!!busy} onPress={() => void pickAndUpload(true)} />}
        </>
      )}
      <Button quiet label={en.myJobs.home} onPress={onHome} />
    </Screen>
  );
}

export default function VerifyId() {
  const { token } = useSession();
  const router = useRouter();
  const client = useMemo(() => ({ baseUrl: apiBaseUrl, getToken: () => token ?? null }), [token]);
  const onHome = () => router.replace('/');
  if (token) return <VerifyIdView key={token} client={client} onHome={onHome} />;
  return (
    <Screen>
      <Title>{t.title}</Title>
      <Body>{token === undefined ? en.signIn.loadingSession : en.errors.unauthenticated}</Body>
      <Button quiet label={en.myJobs.home} onPress={onHome} />
    </Screen>
  );
}
