import { ApiError, getJobApplicants, setShortlisted } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { formatMoney, type JobApplicant } from '@jeeker/shared';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { FlatList, Image, Pressable, Text, View } from 'react-native';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, Title, useTheme } from './signin/ui';

const t = en.applicants;
const s = en.shortlist;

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
  return <ApplicantScreen />;
}

export function ApplicantScreen({ shortlist = false }: { shortlist?: boolean }) {
  const { token } = useSession();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Applicants
      key={`${id}:${token}:${shortlist}`}
      id={id}
      token={token}
      shortlist={shortlist}
      onHire={(applicationId) =>
        router.push({
          pathname: '/jobs/[id]/applicants/[applicationId]/hire',
          params: { id, applicationId },
        })
      }
      onMessage={(applicationId) => router.push({ pathname: '/chats/[applicationId]', params: { applicationId } })}
      onBack={() => router.navigate({ pathname: shortlist ? '/jobs/[id]/applicants' : '/jobs/[id]', params: { id } })}
      onOpenShortlist={() => router.push({ pathname: '/jobs/[id]/shortlist', params: { id } })}
      onProfile={(workerId) => router.push({ pathname: '/workers/[id]', params: { id: workerId } })}
    />
  );
}

function Applicants({
  id,
  token,
  shortlist,
  onOpenShortlist,
  onBack,
  onHire,
  onMessage,
  onProfile,
}: {
  id: string;
  token: string | null | undefined;
  shortlist: boolean;
  onOpenShortlist(): void;
  onBack(): void;
  onHire(applicationId: string): void;
  onMessage(applicationId: string): void;
  onProfile(workerId: string): void;
}) {
  const { colours } = useTheme();
  const [result, setResult] = useState<JobApplicant[] | string>();
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState<string>();
  const [saveError, setSaveError] = useState<{ id: string; code: string }>();
  const pending = useRef<Promise<void> | undefined>(undefined);

  function updateShortlist(applicationId: string, shortlisted: boolean) {
    if (!token || pending.current) return;
    setSaving(applicationId);
    setSaveError(undefined);
    pending.current = setShortlisted({ baseUrl: apiBaseUrl, getToken: () => token }, applicationId, shortlisted)
      .then((application) => {
        setResult((previous) => Array.isArray(previous)
          ? previous.map((card) => card.application_id === application.id
            ? { ...card, shortlisted: application.shortlisted }
            : card)
          : previous);
      }, (error: unknown) => {
        setSaveError({ id: applicationId, code: error instanceof ApiError ? error.code : 'unknown' });
      }).finally(() => {
        pending.current = undefined;
        setSaving(undefined);
      });
  }
  const error =
    token === null ? 'unauthenticated' : typeof result === 'string' ? result : undefined;
  const heading = { ...type.title3, fontFamily: fontFamily.display, color: colours.text };

  useFocusEffect(useCallback(() => {
    if (!token) return;
    setResult(undefined);
    setSaveError(undefined);
    let active = true;
    void (async () => {
      await pending.current;
      if (!active) return;
      return getJobApplicants({ baseUrl: apiBaseUrl, getToken: () => token }, id).then(
        (applicants) => {
          if (active) setResult(applicants);
        },
        (error: unknown) => {
          if (active) setResult(error instanceof ApiError ? error.code : 'unknown');
        },
      );
    })();
    return () => {
      active = false;
    };
  }, [id, token, attempt]));

  const selected = Array.isArray(result)
    ? result.filter((applicant) => applicant.status === 'pending' && applicant.shortlisted)
    : [];
  const cards = Array.isArray(result) ? (shortlist ? selected : result) : undefined;

  return (
    <Screen>
      <Title>{shortlist ? s.title : t.title}</Title>
      {!shortlist && cards && (
        <Button quiet label={s.count.replace('{count}', String(selected.length))} disabled={saving !== undefined} onPress={onOpenShortlist} />
      )}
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
            <Body>{shortlist ? s.loading : t.loading}</Body>
          </View>
        ) : (
          cards &&
          (cards.length === 0 ? (
            <View accessibilityLiveRegion="polite">
              <Text accessibilityRole="header" style={heading}>
                {shortlist ? s.empty : t.empty}
              </Text>
              <Body>{shortlist ? s.emptyHint : t.emptyHint}</Body>
            </View>
          ) : (
            <FlatList
              data={cards}
              keyExtractor={(item) => item.application_id}
              contentContainerStyle={{ gap: space[2] }}
              renderItem={({ item: { application_id, worker, offering, note, status, shortlisted } }) => (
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
                      label={saving === application_id ? s.saving : shortlist ? s.remove : shortlisted ? s.onShortlist : s.add}
                      disabled={saving !== undefined}
                      onPress={() => updateShortlist(application_id, !shortlisted)}
                    />
                  )}
                  {saveError?.id === application_id && (
                    <ErrorText>{saveError.code === 'not_found' ? s.missing : errorText(saveError.code)}</ErrorText>
                  )}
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
      <Button quiet label={shortlist ? s.back : t.back} onPress={onBack} />
    </Screen>
  );
}
