import { ApiError, getMyCertificates, uploadCertificate, type ClientOptions } from '@jeeker/api-client';
import { fontFamily, radius, space, type } from '@jeeker/design-tokens';
import { certificateErrorText, en } from '@jeeker/i18n';
import type { CertificateRequirement } from '@jeeker/shared';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import { LoadingState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { PrivateImageUpload } from './PrivateImageUpload';
import { useSession } from './session';
import { Body, Button, Screen, Title, useTheme } from './signin/ui';

const t = en.certificates;
const actions = en.verifyId;

function CertificatesView({ client, onBack }: { client: ClientOptions; onBack?: () => void }) {
  const { colours } = useTheme();
  const [requirements, setRequirements] = useState<CertificateRequirement[]>();
  const [error, setError] = useState<string | ApiError>();
  const [loading, setLoading] = useState(true);
  const [check, setCheck] = useState(0);

  useFocusEffect(useCallback(() => {
    setLoading(true);
    setError(undefined);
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
  }, [client, check]));

  function refresh() {
    setCheck((value) => value + 1);
  }

  return (
    <Screen scroll>
      <Title>{t.title}</Title>
      {loading && <LoadingState label={t.loading} />}
      {error && <RequestState error={error} fallback={certificateErrorText('', false)} retry={refresh} prerequisite={{ href: "/choose-role", label: en.screenState.chooseRole, message: en.screenState.workerRoleRequired }} />}
      {error && <Button label={actions.retry} onPress={refresh} />}
      {!loading && !error && requirements?.length === 0 && <Body>{t.empty}</Body>}
      {requirements?.map((requirement) => {
        const { id, name, categoryName, certificate } = requirement;
        const status = certificate?.status ?? 'none';
        return (
          <View key={id} style={{
            backgroundColor: colours.surface, borderRadius: radius.lg, padding: space[4], gap: space[2],
          }}>
            <Text accessibilityRole="header" style={{ ...type.title3, fontFamily: fontFamily.display, color: colours.text }}>{name}</Text>
            <Body>{categoryName}</Body>
            <Body live>{t[status]}</Body>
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
          </View>
        );
      })}
      {!error && requirements?.some(({ certificate }) => certificate?.status === 'pending') && (
        <Button label={actions.refresh} disabled={loading} onPress={refresh} />
      )}
      {onBack && <Button quiet label={en.offerings.title} onPress={onBack} />}
    </Screen>
  );
}

export default function Certificates() {
  const { token } = useSession();
  const router = useRouter();
  const client = useMemo(() => ({ baseUrl: apiBaseUrl, getToken: () => token ?? null }), [token]);
  const onBack = () => router.replace('/offerings');

  if (token) return <CertificatesView key={token} client={client} onBack={onBack} />;
  return (
    <Screen>
      <Title>{t.title}</Title>
      <Body>{token === undefined ? en.signIn.loadingSession : en.errors.unauthenticated}</Body>
      <Button quiet label={en.myJobs.home} onPress={() => router.replace('/')} />
    </Screen>
  );
}
