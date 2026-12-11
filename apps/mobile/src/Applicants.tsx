import { ApiError, getJobApplicants } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { formatMoney, type JobApplicant } from '@jeeker/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Image, Pressable, Text, View } from 'react-native';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, Title, useTheme } from './signin/ui';

const t = en.applicants;

export function ApplicantAvatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  const { colours } = useTheme();
  const [failed, setFailed] = useState(false);
  const circle = { width: size.controlMd, height: size.controlMd, borderRadius: radius.full };
  if (photoUrl && !failed) {
    return (
      <Image
        source={{ uri: photoUrl }}
        accessibilityLabel={t.photoLabel.replace('{name}', name)}
        accessible
        accessibilityRole="image"
        onError={() => setFailed(true)}
        style={{ ...circle, backgroundColor: colours.surface }}
      />
    );
  }
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        ...circle,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colours.selected,
      }}
    >
      <Text style={{ ...type.title3, fontFamily: fontFamily.display, color: colours.text }}>
        {Array.from(name)[0]?.toUpperCase()}
      </Text>
    </View>
  );
}

export default function ApplicantsPage() {
  const { token } = useSession();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Applicants
      key={`${id}:${token}`}
      id={id}
      token={token}
      onHire={(applicationId) =>
        router.push({
          pathname: '/jobs/[id]/applicants/[applicationId]/hire',
          params: { id, applicationId },
        })
      }
      onMessage={(applicationId) => router.push({ pathname: '/chats/[applicationId]', params: { applicationId } })}
      onBack={() => router.navigate({ pathname: '/jobs/[id]', params: { id } })}
      onProfile={(workerId) => router.push({ pathname: '/workers/[id]', params: { id: workerId } })}
    />
  );
}

function Applicants({
  id,
  token,
  onBack,
  onHire,
  onMessage,
  onProfile,
}: {
  id: string;
  token: string | null | undefined;
  onBack(): void;
  onHire(applicationId: string): void;
  onMessage(applicationId: string): void;
  onProfile(workerId: string): void;
}) {
  const { colours } = useTheme();
  const [result, setResult] = useState<JobApplicant[] | string>();
  const [attempt, setAttempt] = useState(0);
  const error =
    token === null ? 'unauthenticated' : typeof result === 'string' ? result : undefined;
  const heading = { ...type.title3, fontFamily: fontFamily.display, color: colours.text };

  useEffect(() => {
    if (!token) return;
    let active = true;
    getJobApplicants({ baseUrl: apiBaseUrl, getToken: () => token }, id).then(
      (applicants) => {
        if (active) setResult(applicants);
      },
      (error: unknown) => {
        if (active) setResult(error instanceof ApiError ? error.code : 'unknown');
      },
    );
    return () => {
      active = false;
    };
  }, [id, token, attempt]);

  return (
    <Screen>
      <Title>{t.title}</Title>
      {error && (
        <>
          <ErrorText>{error === 'permission_denied' ? t.notAllowed : errorText(error)}</ErrorText>
          {token && error !== 'permission_denied' && (
            <Button
              label={t.retry}
              onPress={() => {
                setResult(undefined);
                setAttempt((previous) => previous + 1);
              }}
            />
          )}
        </>
      )}
      {!error &&
        (result === undefined ? (
          <View accessibilityLiveRegion="polite">
            <Body>{t.loading}</Body>
          </View>
        ) : (
          Array.isArray(result) &&
          (result.length === 0 ? (
            <View accessibilityLiveRegion="polite">
              <Text accessibilityRole="header" style={heading}>
                {t.empty}
              </Text>
              <Body>{t.emptyHint}</Body>
            </View>
          ) : (
            <FlatList
              data={result}
              keyExtractor={(item) => item.application_id}
              contentContainerStyle={{ gap: space[2] }}
              renderItem={({ item: { application_id, worker, offering, note, status } }) => (
                <View
                  style={{
                    gap: space[1],
                    padding: space[3],
                    borderWidth: 1,
                    borderColor: colours.borderStrong,
                    borderRadius: radius.md,
                  }}
                >
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel={en.workerProfile.viewProfile.replace(
                      '{name}',
                      worker.first_name ?? t.fallbackName,
                    )}
                    onPress={() => onProfile(worker.id)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}
                  >
                    <ApplicantAvatar
                      key={worker.photo_url}
                      photoUrl={worker.photo_url}
                      name={worker.first_name ?? t.fallbackName}
                    />
                    <Text accessibilityRole="header" style={{ ...heading, flexShrink: 1 }}>
                      {worker.first_name ?? t.fallbackName}
                    </Text>
                  </Pressable>
                  {worker.id_verified && <Body>{t.idVerified}</Body>}
                  {offering.rate_cents !== null && (
                    <Body>
                      {t.rate.replace(
                        '{rate}',
                        formatMoney(offering.rate_cents, offering.currency),
                      )}
                    </Body>
                  )}
                  <Body>{t.jobsCompleted.replace('{count}', String(offering.jobs_completed))}</Body>
                  <Body>
                    {offering.rating_avg === null
                      ? t.noRatings
                      : t.rating.replace('{rating}', String(offering.rating_avg))}
                  </Body>
                  {note && <Body secondary={false}>{note}</Body>}
                  <Body>{t.statuses[status]}</Body>
                  <Button quiet label={en.chat.message} onPress={() => onMessage(application_id)} />
                  {status === 'pending' && (
                    <Button
                      quiet
                      label={en.confirmHire.hire}
                      onPress={() => onHire(application_id)}
                    />
                  )}
                </View>
              )}
            />
          ))
        ))}
      <Button quiet label={t.back} onPress={onBack} />
    </Screen>
  );
}
