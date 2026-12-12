'use client';

import {
  ApiError, getIdDocument, newIdempotencyKey, uploadIdDocument, type ClientOptions,
} from '@jeeker/api-client';
import { radius, space } from '@jeeker/design-tokens';
import { en, idDocumentErrorText } from '@jeeker/i18n';
import { ID_DOCUMENT_MAX_BYTES, ID_DOCUMENT_MAX_SIDE, type IdDocument } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

import { compressPhoto } from './BasicDetails';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, Title } from './signin/ui';

const t = en.verifyId;
const imageTypes = 'image/jpeg,image/png,image/webp';
type Upload = { image: Blob; key: string };

export function VerifyIdView({ client, onHome }: { client: ClientOptions; onHome?: () => void }) {
  const [document, setDocument] = useState<IdDocument | null>();
  const [alreadyVerified, setAlreadyVerified] = useState(false);
  const [check, setCheck] = useState(0);
  const [loadError, setLoadError] = useState<string>();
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
      if (image.size > ID_DOCUMENT_MAX_BYTES) return setUploadError(t.tooLarge);
      await upload({ image, key: newIdempotencyKey() });
    } catch {
      setUploadError(t.badImage);
    } finally {
      setBusy(undefined);
    }
  }

  const status = alreadyVerified ? 'approved' : document === null ? 'none' : document?.status;
  const canUpload = status === 'none' || status === 'rejected';
  return (
    <Screen>
      <Title>{t.title}</Title>
      <div role="status" style={{ background: c('surface'), borderRadius: radius.lg, padding: space[4] }}>
        {status && <Body>{t[status]}</Body>}
        {status === 'rejected' && document?.rejectionReason && <Body>{document.rejectionReason}</Body>}
        {!status && !loadError && <Body>{t.loading}</Body>}
        {busy && <Body>{t[busy]}</Body>}
      </div>
      <ErrorText>{loadError ?? uploadError}</ErrorText>
      {loadError && <Button label={t.retry} onClick={refresh} />}
      {!loadError && status === 'pending' && <Button label={t.refresh} onClick={refresh} />}
      {canUpload && (
        <>
          <Body>{t.hint}</Body>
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
          {retryUpload && <Button label={t.retry} disabled={!!busy} onClick={() => void upload(retryUpload)} />}
          <Button label={status === 'rejected' ? t.uploadAgain : t.upload} disabled={!!busy} onClick={() => picker.current?.click()} />
          <Button quiet label={t.camera} disabled={!!busy} onClick={() => camera.current?.click()} />
        </>
      )}
      {onHome && <Button quiet label={en.myJobs.home} onClick={onHome} />}
    </Screen>
  );
}

export default function VerifyId() {
  const { token } = useSession();
  const router = useRouter();
  const client = useMemo(() => ({ baseUrl: apiBaseUrl, getToken: () => token ?? null }), [token]);
  if (token) return <VerifyIdView key={token} client={client} onHome={() => router.push('/')} />;
  return (
    <Screen>
      <Title>{t.title}</Title>
      <Body>{token === undefined ? en.signIn.loadingSession : en.errors.unauthenticated}</Body>
      <Button quiet label={en.myJobs.home} onClick={() => router.push('/')} />
    </Screen>
  );
}
