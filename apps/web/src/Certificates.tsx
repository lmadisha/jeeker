'use client';

import { ApiError, getMyCertificates, uploadCertificate, type ClientOptions } from '@jeeker/api-client';
import { fontFamily, radius, space, type } from '@jeeker/design-tokens';
import { certificateErrorText, en } from '@jeeker/i18n';
import type { CertificateRequirement } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import { LoadingState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { PrivateImageUpload } from './PrivateImageUpload';
import { useSession } from './session';
import { Body, Button, c, Screen, text, Title } from './signin/ui';

const t = en.certificates;
const actions = en.verifyId;

export function CertificatesView({ client, onBack }: { client: ClientOptions; onBack?: () => void }) {
  const [requirements, setRequirements] = useState<CertificateRequirement[]>();
  const [error, setError] = useState<string | ApiError>();
  const [loading, setLoading] = useState(true);
  const [check, setCheck] = useState(0);

  useEffect(() => {
    let current = true;
    getMyCertificates(client).then(
      (result) => {
        if (!current) return;
        setRequirements((items) => {
          if (!items) return result.requirements;
          const local = new Map(items.map(({ id, certificate }) => [id, certificate]));
          return result.requirements.map((item) => {
            const certificate = local.get(item.id);
            // A status check can finish after an upload whose submission it missed.
            return certificate && certificate.submittedAt > (item.certificate?.submittedAt ?? '')
              ? { ...item, certificate }
              : item;
          });
        });
      },
      (failure: unknown) => {
        if (current) setError(failure instanceof ApiError ? failure : certificateErrorText('', false));
      },
    ).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [client, check]);

  function refresh() {
    setLoading(true);
    setError(undefined);
    setCheck((value) => value + 1);
  }

  return (
    <Screen>
      <Title>{t.title}</Title>
      {loading && <LoadingState label={t.loading} />}
      {error && <RequestState error={error} fallback={certificateErrorText('', false)} retry={refresh} prerequisite={{ href: "/choose-role", label: en.screenState.chooseRole, message: en.screenState.workerRoleRequired }} />}
      {error && <Button label={actions.retry} onClick={refresh} />}
      {!loading && !error && requirements?.length === 0 && <Body>{t.empty}</Body>}
      {requirements?.map((requirement) => {
        const { id, name, categoryName, certificate } = requirement;
        const status = certificate?.status ?? 'none';
        return (
          <section key={id} aria-labelledby={`requirement-${id}`} style={{
            backgroundColor: c('surface'), borderRadius: radius.lg, padding: space[4], display: 'grid', gap: space[2],
          }}>
            <h2 id={`requirement-${id}`} style={{ ...text(type.title3), fontFamily: fontFamily.displayWeb, margin: 0 }}>{name}</h2>
            <Body>{categoryName}</Body>
            <div role="status"><Body>{t[status]}</Body></div>
            {status === 'rejected' && certificate?.rejectionReason && <Body>{certificate.rejectionReason}</Body>}
            {(status === 'none' || status === 'rejected') && (
              <PrivateImageUpload
                copy={t}
                rejected={status === 'rejected'}
                errorText={(code) => certificateErrorText(code, true)}
                onUpload={async (image, key) => {
                  const { certificate } = await uploadCertificate(client, id, image, 'image/jpeg', key);
                  setRequirements((items) => items?.map((item) => item.id === id ? { ...item, certificate } : item));
                }}
                onConflict={(code) => {
                  if (code !== 'certificate_pending' && code !== 'certificate_approved') return false;
                  refresh();
                  return true;
                }}
              />
            )}
          </section>
        );
      })}
      {!error && requirements?.some(({ certificate }) => certificate?.status === 'pending') && (
        <Button label={actions.refresh} disabled={loading} onClick={refresh} />
      )}
      {onBack && <Button quiet label={en.offerings.title} onClick={onBack} />}
    </Screen>
  );
}

export default function Certificates() {
  const { token } = useSession();
  const router = useRouter();
  const client = useMemo(() => ({ baseUrl: apiBaseUrl, getToken: () => token ?? null }), [token]);
  const onBack = () => router.push('/offerings');

  if (token) return <CertificatesView key={token} client={client} onBack={onBack} />;
  return (
    <Screen>
      <Title>{t.title}</Title>
      <Body>{token === undefined ? en.signIn.loadingSession : en.errors.unauthenticated}</Body>
      <Button quiet label={en.myJobs.home} onClick={() => router.push('/')} />
    </Screen>
  );
}
