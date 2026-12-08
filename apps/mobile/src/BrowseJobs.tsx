import { ApiError, browseOpenJobs } from '@jeeker/api-client';
import { fontFamily, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { formatJobStart, formatMoney, OPEN_JOBS_MAX_QUERY_LENGTH, type JobInput, type OpenJobsPage } from '@jeeker/shared';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { apiBaseUrl } from './config';
import { getDeviceLocation } from './location';
import { useSession } from './session';
import { Body, Button, ErrorText, Field, Screen, Title, useTheme } from './signin/ui';

const t = en.browseJobs;

type State =
  | { kind: 'locating' | 'locationError' | 'signedOut' }
  | { kind: 'loading'; page?: OpenJobsPage }
  | { kind: 'error'; code: string; page?: OpenJobsPage }
  | { kind: 'ready'; page: OpenJobsPage };

interface ViewProps {
  state: State;
  query: string;
  onQuery(value: string): void;
  onSearch(): void;
  onRetry(): void;
  onMore(): void;
  onHome(): void;
}

function distanceLabel(metres: number): string {
  return metres < 1000
    ? t.metres.replace('{distance}', String(metres))
    : t.kilometres.replace('{distance}', (metres / 1000).toFixed(1));
}

function BrowseJobsView({ state, query, onQuery, onSearch, onRetry, onMore, onHome }: ViewProps) {
  const { colours } = useTheme();
  const page = 'page' in state ? state.page : undefined;
  const loading = state.kind === 'loading';
  const readyForSearch = loading || state.kind === 'ready' || state.kind === 'error';
  return (
    <Screen>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space[4], paddingBottom: space[6] }}>
        <Title>{t.title}</Title>
        {readyForSearch && (
          <View style={{ gap: space[2] }}>
            <Field label={t.searchLabel} value={query} maxLength={OPEN_JOBS_MAX_QUERY_LENGTH}
              onChangeText={onQuery} returnKeyType="search" onSubmitEditing={() => { if (!loading) onSearch(); }} />
            <Button label={t.search} onPress={onSearch} disabled={loading} />
          </View>
        )}
        {(state.kind === 'locating' || loading) && (
          <View accessibilityLiveRegion="polite"><Body>{loading ? t.loading : t.locating}</Body></View>
        )}
        {state.kind === 'signedOut' && <ErrorText>{errorText('unauthenticated')}</ErrorText>}
        {state.kind === 'locationError' && <ErrorText>{t.locationError}</ErrorText>}
        {state.kind === 'error' && <ErrorText>{errorText(state.code)}</ErrorText>}
        {(state.kind === 'locationError' || state.kind === 'error') && <Button quiet label={en.postJob.retry} onPress={onRetry} />}
        {state.kind === 'ready' && !state.page.jobs.length && (
          <View accessibilityLiveRegion="polite"><Body>{t.empty}</Body></View>
        )}
        {page?.jobs.map((job) => (
          <View key={job.id} style={{ gap: space[1], paddingBottom: space[3], borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colours.borderStrong }}>
            <Text accessibilityRole="header" style={{ ...type.label, fontFamily: fontFamily.text, color: colours.text }}>{job.title}</Text>
            <Body>{job.category_name}</Body>
            <Body>{formatJobStart(job.starts_at)}</Body>
            <Body>{formatMoney(job.price_cents, job.currency)}</Body>
            <Body>{distanceLabel(job.distance_m)}</Body>
            {job.urgent && <Body>{t.urgent}</Body>}
          </View>
        ))}
        {state.kind === 'ready' && state.page.next_cursor !== null && <Button quiet label={t.loadMore} onPress={onMore} />}
        <Button quiet label={en.myJobs.home} onPress={onHome} />
      </ScrollView>
    </Screen>
  );
}

interface FeedRequest {
  q: string;
  previous?: OpenJobsPage;
}

export default function BrowseJobs() {
  const { token } = useSession();
  const router = useRouter();
  return <BrowseFeed key={token} token={token} onHome={() => router.push('/')} />;
}

function BrowseFeed({ token, onHome }: { token: string | null | undefined; onHome(): void }) {
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState<JobInput['location'] | null>();
  const [locationAttempt, setLocationAttempt] = useState(0);
  const [request, setRequest] = useState<FeedRequest>({ q: '' });
  const [state, setState] = useState<State>({ kind: 'locating' });

  useEffect(() => {
    if (!token) return;
    let active = true;
    void getDeviceLocation().then((point) => {
      if (!active) return;
      setLocation(point);
      setState(point ? { kind: 'loading' } : { kind: 'locationError' });
    });
    return () => { active = false; };
  }, [token, locationAttempt]);

  useEffect(() => {
    if (!token || !location) return;
    let active = true;
    const { previous, q } = request;
    browseOpenJobs({ baseUrl: apiBaseUrl, getToken: () => token }, {
      ...location, q, cursor: previous?.next_cursor ?? undefined,
    }).then(
      (page) => {
        if (!active) return;
        const jobs = [...(previous?.jobs ?? []), ...page.jobs];
        setState({ kind: 'ready', page: {
          ...page, jobs: Array.from(new Map(jobs.map((job) => [job.id, job])).values()),
        } });
      },
      (error: unknown) => {
        if (active) setState({ kind: 'error', code: error instanceof ApiError ? error.code : 'unknown', page: previous });
      },
    );
    return () => { active = false; };
  }, [token, location, request]);

  const load = (next: FeedRequest) => {
    setState({ kind: 'loading', page: next.previous });
    setRequest(next);
  };

  return (
    <BrowseJobsView
      state={token === null ? { kind: 'signedOut' } : state}
      query={query}
      onQuery={setQuery}
      onSearch={() => load({ q: query.trim() })}
      onMore={() => {
        if (state.kind === 'ready' && state.page.next_cursor) load({ q: request.q, previous: state.page });
      }}
      onRetry={() => {
        if (state.kind === 'locationError') {
          setState({ kind: 'locating' });
          setLocationAttempt(locationAttempt + 1);
        } else load({ ...request });
      }}
      onHome={onHome}
    />
  );
}
