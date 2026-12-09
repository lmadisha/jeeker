import { ApiError, getJobApplicants } from '@jeeker/api-client';
import { fontFamily, radius, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { formatMoney, type JobApplicant } from '@jeeker/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Text, View } from 'react-native';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, Title, useTheme } from './signin/ui';

const t = en.applicants;

export default function ApplicantsPage() {
  const { token } = useSession();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Applicants key={`${id}:${token}`} id={id} token={token}
    onBack={() => router.navigate({ pathname: '/jobs/[id]', params: { id } })} />;
}

function Applicants({ id, token, onBack }: {
  id: string; token: string | null | undefined; onBack(): void;
}) {
  const { colours } = useTheme();
  const [result, setResult] = useState<JobApplicant[] | string>();
  const [attempt, setAttempt] = useState(0);
  const error = token === null ? 'unauthenticated' : typeof result === 'string' ? result : undefined;
  const heading = { ...type.title3, fontFamily: fontFamily.display, color: colours.text };

  useEffect(() => {
    if (!token) return;
    let active = true;
    getJobApplicants({ baseUrl: apiBaseUrl, getToken: () => token }, id).then(
      (applicants) => { if (active) setResult(applicants); },
      (error: unknown) => { if (active) setResult(error instanceof ApiError ? error.code : 'unknown'); },
    );
    return () => { active = false; };
  }, [id, token, attempt]);

  return (
    <Screen>
      <Title>{t.title}</Title>
      {error && <>
        <ErrorText>{error === 'permission_denied' ? t.notAllowed : errorText(error)}</ErrorText>
        {token && error !== 'permission_denied' && <Button label={t.retry}
          onPress={() => { setResult(undefined); setAttempt((previous) => previous + 1); }} />}
      </>}
      {!error && (result === undefined
        ? <View accessibilityLiveRegion="polite"><Body>{t.loading}</Body></View>
        : Array.isArray(result) && (result.length === 0
          ? <View accessibilityLiveRegion="polite">
            <Text accessibilityRole="header" style={heading}>{t.empty}</Text>
            <Body>{t.emptyHint}</Body>
          </View>
          : <FlatList data={result} keyExtractor={(item) => item.application_id}
            contentContainerStyle={{ gap: space[2] }}
            renderItem={({ item: { worker, offering, note, status } }) => (
              <View style={{ gap: space[1], padding: space[3], borderWidth: 1, borderColor: colours.borderStrong, borderRadius: radius.md }}>
                <Text accessibilityRole="header" style={heading}>{worker.first_name ?? t.fallbackName}</Text>
                {worker.id_verified && <Body>{t.idVerified}</Body>}
                {offering.rate_cents !== null && <Body>{t.rate.replace('{rate}', formatMoney(offering.rate_cents, offering.currency))}</Body>}
                <Body>{t.jobsCompleted.replace('{count}', String(offering.jobs_completed))}</Body>
                <Body>{offering.rating_avg === null ? t.noRatings : t.rating.replace('{rating}', String(offering.rating_avg))}</Body>
                {note && <Body secondary={false}>{note}</Body>}
                <Body>{t.statuses[status]}</Body>
              </View>
            )} />))}
      <Button quiet label={t.back} onPress={onBack} />
    </Screen>
  );
}
