import { ApiError, getWorkerProfile } from '@jeeker/api-client';
import { fontFamily, space, type } from '@jeeker/design-tokens';
import { en, reviewStars } from '@jeeker/i18n';
import { formatMoney, type WorkerProfile } from '@jeeker/shared';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { ApplicantAvatar } from './Applicants';
import { apiBaseUrl } from './config';
import { OfferingMediaGrid } from './OfferingMedia';
import { ReportLink } from './ReportOrBlock';
import { useSession } from './session';
import { Body, Button, Screen, Title, useTheme } from './signin/ui';

const t = en.workerProfile;

export type ProfileResult = WorkerProfile | string | ApiError | undefined;

/** Loads one worker's public profile. Shared by S-10 and W-09. */
export function useWorkerProfile(id: string | undefined, token: string | null | undefined) {
  const [result, setResult] = useState<WorkerProfile | string | ApiError>();
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    if (!token || !id) return;
    let active = true;
    getWorkerProfile({ baseUrl: apiBaseUrl, getToken: () => token }, id).then(
      (profile) => {
        if (active) setResult(profile);
      },
      (error: unknown) => {
        if (active) setResult(error instanceof ApiError ? error : 'unknown');
      },
    );
    return () => {
      active = false;
    };
  }, [id, token, attempt]));
  const retry = () => {
    setResult(undefined);
    setAttempt((previous) => previous + 1);
  };
  return { result: token === null ? 'unauthenticated' : result, retry };
}

export function ProfileBody({ result, onRetry }: { result: ProfileResult; onRetry?: () => void }) {
  const { colours } = useTheme();
  const router = useRouter();
  const heading = { ...type.title3, fontFamily: fontFamily.display, color: colours.text };
  if (result === undefined) {
    return (
      <LoadingState label={t.loading} />
    );
  }
  if (typeof result === 'string' || result instanceof ApiError) {
    const code = result instanceof ApiError ? result.code : result;
    return <RequestState error={result}
      fallback={code === 'not_found' ? t.notFound : code === 'permission_denied' ? t.notAllowed : undefined}
      retry={code !== 'not_found' && code !== 'permission_denied' ? onRetry : undefined} />;
  }
  const name = result.first_name ?? t.fallbackName;
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <ApplicantAvatar key={result.photo_url} photoUrl={result.photo_url} name={name} />
        <Text accessibilityRole="header" style={{ ...heading, flexShrink: 1 }}>
          {name}
        </Text>
      </View>
      {result.badges.id_verified && <Body>{t.idVerified}</Body>}
      {result.new_worker && (
        <View>
          <Text accessibilityRole="header" style={heading}>
            {t.newTitle}
          </Text>
          <Body>{t.newHint.replace('{name}', name)}</Body>
        </View>
      )}
      {result.offerings.length === 0 && <EmptyState message={t.noCategories} action={<Button quiet label={t.back} onPress={() => router.back()} />} />}
      {result.offerings.map((offering) => (
        <View key={offering.category_id} style={{ gap: space[1] }}>
          <Text accessibilityRole="header" style={heading}>
            {offering.category_name}
          </Text>
          <Body>
            {offering.rate_cents === null
              ? t.noRate
              : t.rate.replace('{rate}', formatMoney(offering.rate_cents, offering.currency))}
          </Body>
          {!result.new_worker && (
            <>
              <Body>{t.jobsCompleted.replace('{count}', String(offering.jobs_completed))}</Body>
              <Body>
                {offering.rating_avg === null
                  ? t.newLabel
                  : t.rating.replace('{rating}', offering.rating_avg.toFixed(1))}
              </Body>
            </>
          )}
          <OfferingMediaGrid items={offering.media} />
          {offering.recent_reviews.length === 0 ? <EmptyState message={t.noReviews} action={<Button quiet label={t.back} onPress={() => router.back()} />} /> : offering.recent_reviews.map((review) => (
            <View key={review.created_at}>
              <Body>{reviewStars(review.stars)}</Body>
              {review.comment && <Body>{review.comment}</Body>}
              {review.author_first_name && <Body>{t.reviewBy.replace('{name}', review.author_first_name)}</Body>}
            </View>
          ))}
        </View>
      ))}
    </>
  );
}

/** S-10: any signed-in user, public fields only. */
export default function WorkerProfilePage() {
  const { token } = useSession();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { result, retry } = useWorkerProfile(id, token);
  return (
    <Screen key={`${id}:${token}`}>
      <Title>{t.title}</Title>
      <ScrollView contentContainerStyle={{ gap: space[3] }}>
        <ProfileBody result={result} onRetry={token ? retry : undefined} />
        {token && typeof result === 'object' && !(result instanceof ApiError) && <ReportLink targetType="user" targetId={result.id} />}
      </ScrollView>
      <Button quiet label={t.back} onPress={() => router.back()} />
    </Screen>
  );
}
