'use client';

import {
  ApiError, getIdDocument, uploadIdDocument, type ClientOptions,
} from '@jeeker/api-client';
import { radius, space } from '@jeeker/design-tokens';
import { en, idDocumentErrorText } from '@jeeker/i18n';
import type { IdDocument } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import { LoadingState, RequestState } from './components/ScreenState';
import { PrivateImageUpload } from './PrivateImageUpload';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, Screen, Title } from './signin/ui';

const t = en.verifyId;

export function VerifyIdView({ client, onHome }: { client: ClientOptions; onHome?: () => void }) {
  const [document, setDocument] = useState<IdDocument | null>();
  const [alreadyVerified, setAlreadyVerified] = useState(false);
  const [check, setCheck] = useState(0);
  const [loadError, setLoadError] = useState<ApiError | string>();

  useEffect(() => {
    let current = true;
    getIdDocument(client).then(
      ({ idDocument }) => { if (current) setDocument(idDocument); },
      (error: unknown) => {
        if (current) setLoadError(error instanceof ApiError ? error : idDocumentErrorText('', false));
      },
    );
    return () => { current = false; };
  }, [client, check]);

  function refresh() {
    setLoadError(undefined);
    setDocument(undefined);
    setCheck((value) => value + 1);
  }

  const status = alreadyVerified ? 'approved' : document === null ? 'none' : document?.status;
  const canUpload = status === 'none' || status === 'rejected';
  return (
    <Screen>
      <Title>{t.title}</Title>
      <div role="status" style={{ background: c('surface'), borderRadius: radius.lg, padding: space[4] }}>
        {status && <Body>{t[status]}</Body>}
        {status === 'rejected' && document?.rejectionReason && <Body>{document.rejectionReason}</Body>}
        {!status && !loadError && <LoadingState label={t.loading} />}
      </div>
      {loadError && <RequestState error={loadError} retry={refresh} fallback={idDocumentErrorText('', false)} />}
      {!loadError && status === 'pending' && <Button label={t.refresh} onClick={refresh} />}
      {canUpload && (
        <PrivateImageUpload
          copy={t}
          rejected={status === 'rejected'}
          errorText={(code) => idDocumentErrorText(code, true)}
          onUpload={async (image, key) => {
            const { idDocument } = await uploadIdDocument(client, image, 'image/jpeg', key);
            setDocument(idDocument);
          }}
          onConflict={(code) => {
            if (code === 'already_verified') setAlreadyVerified(true);
            if (code === 'already_verified' || code === 'id_document_pending') {
              refresh();
              return true;
            }
            return false;
          }}
        />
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
