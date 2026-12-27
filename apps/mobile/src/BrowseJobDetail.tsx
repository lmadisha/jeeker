import { ApiError, getOpenJob } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { browseDistance, en, errorText } from '@jeeker/i18n';
import { formatJobStart, formatMoney, type OpenJobDetail } from '@jeeker/shared';
import { Link, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { LoadingState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { getDeviceLocation } from './location';
import { JobRequirements } from './JobRequirements';
import { ReportLink } from './ReportOrBlock';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, Title, useTheme } from './signin/ui';

const t = en.browseJobs;

type State =
  | { kind: 'locating' | 'loading' | 'denied' | 'unavailable' | 'notFound' }
  | { kind: 'error'; code: string; failure?: ApiError }
  | { kind: 'ready'; job: OpenJobDetail };

function BrowseJobDetailView({ state, onRetry }: { state: State; onRetry?: () => void }) {
  const { colours } = useTheme();
  const job = state.kind === 'ready' ? state.job : null;
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: space[4], paddingBottom: space[6] }}>
        {job && <>
          <Title>{job.title}</Title>
          <Body>{job.category_name}</Body>
          {job.urgent && <Body>{t.urgent}</Body>}
          <Body>{job.description}</Body>
          <Body>{formatJobStart(job.starts_at)}</Body>
          {job.area && <Body>{job.area}</Body>}
          <Body>{browseDistance(job.distance_m)}</Body>
          <Body>{formatMoney(job.price_cents, job.currency)}</Body>
          <Body>{t.workersNeeded.replace('{count}', String(job.workers_needed))}</Body>
          <Body>{job.client_rating === null ? t.noReviews : t.clientRating.replace('{rating}', job.client_rating.toFixed(1))}</Body>
          {job.application_id && <Link href={{ pathname: '/chats/[applicationId]', params: { applicationId: job.application_id } }} asChild>
            <Pressable accessibilityRole="link" style={{ minHeight: size.touchMin, justifyContent: 'center' }}>
              <Text style={{ ...type.button, color: colours.link }}>{en.chat.message}</Text>
            </Pressable>
          </Link>}
          <JobRequirements requirements={job.requirements} />
          <ReportLink targetType="job" targetId={job.id} />
          {job.applied ? <Body>{errorText('already_applied')}</Body> : (
            <Link href={`/browse/${job.id}/apply`} asChild>
              <Pressable accessibilityRole="link" style={{
                minHeight: size.controlLg, justifyContent: 'center', alignItems: 'center',
                borderRadius: radius.full, backgroundColor: colours.action,
              }}>
                <Text style={{ ...type.button, color: colours.onAction }}>{t.apply}</Text>
              </Pressable>
            </Link>
          )}
        </>}
        {(state.kind === 'locating' || state.kind === 'loading') && (
          <LoadingState label={state.kind === 'locating' ? t.locating : t.loadingDetail} />
        )}
        {state.kind === 'notFound' && <View accessibilityLiveRegion="polite"><Body>{t.notOpen}</Body></View>}
        {state.kind === 'denied' && <ErrorText>{t.locationError}</ErrorText>}
        {state.kind === 'unavailable' && <ErrorText>{en.screenState.locationUnavailable}</ErrorText>}
        {state.kind === 'error' && <RequestState error={state.failure ?? state.code} />}
        {onRetry && (state.kind === 'denied' || state.kind === 'unavailable' || state.kind === 'error') && (
          <Button label={en.postJob.retry} onPress={onRetry} />
        )}
        <Link href="/browse" dismissTo asChild>
          <Pressable accessibilityRole="link" style={{ minHeight: size.touchMin, justifyContent: 'center', alignItems: 'center' }}>
            <Text style={{ ...type.button, color: colours.link }}>{t.backToBrowse}</Text>
          </Pressable>
        </Link>
      </ScrollView>
    </Screen>
  );
}

export default function BrowseJobDetail() {
  const { token } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  return <JobDetails key={`${id}:${token}`} id={id} token={token} />;
}

function JobDetails({ id, token }: { id: string; token: string | null | undefined }) {
  const [state, setState] = useState<State>({ kind: 'locating' });
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(useCallback(() => {
    if (!token) return;
    let active = true;
    void getDeviceLocation().then((point) => {
      if (!active) return;
      setState({ kind: 'loading' });
      getOpenJob({ baseUrl: apiBaseUrl, getToken: () => token }, id, typeof point === 'string' ? null : point).then(
        (job) => { if (active) setState(job ? { kind: 'ready', job } : { kind: point === 'denied' ? 'denied' : 'unavailable' }); },
        (error: unknown) => {
          if (!active) return;
          const code = error instanceof ApiError ? error.code : 'unknown';
          setState(code === 'not_found' ? { kind: 'notFound' } : { kind: 'error', code, failure: error instanceof ApiError ? error : undefined });
        },
      );
    });
    return () => { active = false; };
  }, [id, token, attempt]));

  return <BrowseJobDetailView state={token === null ? { kind: 'error', code: 'unauthenticated' } : state}
    onRetry={token ? () => { setState({ kind: 'locating' }); setAttempt(attempt + 1); } : undefined} />;
}
