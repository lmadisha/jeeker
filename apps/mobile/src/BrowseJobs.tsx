import { ApiError, browseOpenJobs, listCategories } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { emptyOpenJobsFilterDraft, openJobsFilters, OPEN_JOBS_DISTANCE_CHOICES_KM,
  OPEN_JOBS_MAX_QUERY_LENGTH, type Category, type JobInput, type OpenJobCard, type OpenJobsFilterDraft, type OpenJobsFilters, type OpenJobsPage } from '@jeeker/shared';
import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { LoadingState, RequestState, NotAllowedState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { getDeviceLocation } from './location';
import { OpenJobListSeparator, OpenJobRow } from './OpenJobRow';
import { useSession } from './session';

import { Body, Button, ErrorText, Field, Screen, Title, useTheme } from './signin/ui';

const t = en.browseJobs;
type JobCardsPage = OpenJobsPage<OpenJobCard>;

type State =
  | { kind: 'locating' | 'locationError' | 'signedOut' }
  | { kind: 'loading'; page?: JobCardsPage }
  | { kind: 'error'; code: string; failure?: ApiError; page?: JobCardsPage }
  | { kind: 'ready'; page: JobCardsPage };

interface FilterProps {
  draft: OpenJobsFilterDraft;
  categories: Category[] | 'loading' | 'error';
  onChange(draft: OpenJobsFilterDraft): void;
  onApply(filters: OpenJobsFilters): void;
  onClear(): void;
  onRetryCategories(): void;
}

interface ViewProps {
  state: State;
  query: string;
  onQuery(value: string): void;
  onSearch(): void;
  onRetry(): void;
  onMore(): void;
  onHome(): void;
  filterPanel?: FilterProps;
  filterCount?: number;
  onToggleFilters?(): void;
}

function FilterChoices({ label, value, choices, onChange }: {
  label: string;
  value: string;
  choices: { value: string; label: string }[];
  onChange(value: string): void;
}) {
  const { colours } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: space[2] }}>
      <Body>{label}</Body>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {choices.map((choice) => {
          const checked = value === choice.value;
          return (
            <Pressable key={choice.value} accessibilityRole="radio" accessibilityState={{ checked }}
              onPress={() => onChange(choice.value)} style={{
                minHeight: size.touchMin, minWidth: size.touchMin, paddingHorizontal: space[3], justifyContent: 'center',
                borderRadius: radius.full, borderWidth: StyleSheet.hairlineWidth, borderColor: colours.borderStrong,
                backgroundColor: checked ? colours.action : colours.canvas,
              }}>
              <Text style={{ ...type.label, color: checked ? colours.onAction : colours.text }}>{choice.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function BrowseFilters({ draft, categories, onChange, onApply, onClear, onRetryCategories }: FilterProps) {
  const filters = openJobsFilters(draft);
  return (
    <View style={{ gap: space[3] }}>
      <FilterChoices label={t.category} value={draft.category} onChange={(category) => onChange({ ...draft, category })}
        choices={[{ value: '', label: t.allCategories },
          ...(Array.isArray(categories) ? categories.map(({ id, name }) => ({ value: id, label: name })) : [])]} />
      {categories === 'loading' && <LoadingState label={en.postJob.categoriesLoading} rows={1} />}
      {categories === 'error' && <>
        <ErrorText>{en.postJob.loadFailed}</ErrorText>
        <Button quiet label={en.postJob.retry} onPress={onRetryCategories} />
      </>}
      <FilterChoices label={t.distance} value={draft.distance} onChange={(distance) => onChange({ ...draft, distance })}
        choices={[{ value: '', label: t.any }, ...OPEN_JOBS_DISTANCE_CHOICES_KM.map((km) => ({
          value: String(km), label: t.distanceChoice.replace('{distance}', String(km)),
        }))]} />
      <FilterChoices label={t.date} value={draft.date} onChange={(date) => onChange({ ...draft, date: date as OpenJobsFilterDraft['date'] })}
        choices={[{ value: '', label: t.any }, { value: 'today', label: t.today }, { value: 'week', label: t.week }]} />
      <Field label={t.minimumPay} keyboardType="number-pad" value={draft.minimumPay}
        onChangeText={(minimumPay) => onChange({ ...draft, minimumPay })}
        error={filters === null ? t.invalidMinimumPay : undefined} />
      <Button label={t.applyFilters} disabled={filters === null} onPress={() => {
        const submitted = openJobsFilters(draft);
        if (submitted) onApply(submitted);
      }} />
      <Button quiet label={t.clear} onPress={onClear} />
    </View>
  );
}

function BrowseJobsView({ state, query, onQuery, onSearch, onRetry, onMore, onHome, filterPanel, filterCount, onToggleFilters }: ViewProps) {
  const { colours } = useTheme();
  const page = 'page' in state ? state.page : undefined;
  const loading = state.kind === 'loading';
  const readyForSearch = loading || state.kind === 'ready' || state.kind === 'error';
  return (
    <Screen>
      <FlatList
        data={page?.jobs}
        keyExtractor={(job) => job.id}
        renderItem={({ item }) => <OpenJobRow job={item} />}
        initialNumToRender={6}
        windowSize={7}
        ItemSeparatorComponent={OpenJobListSeparator}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: space[6] }}
        ListHeaderComponent={<View style={{ gap: space[4], paddingBottom: space[4] }}>
          <Title>{t.title}</Title>
          {readyForSearch && (
            <View style={{ gap: space[2] }}>
              <Field label={t.searchLabel} value={query} maxLength={OPEN_JOBS_MAX_QUERY_LENGTH}
                onChangeText={onQuery} returnKeyType="search" onSubmitEditing={() => { if (!loading) onSearch(); }} />
              <Button label={t.search} onPress={onSearch} disabled={loading} />
            </View>
          )}
          {readyForSearch && <Pressable accessibilityRole="button" accessibilityState={{ expanded: Boolean(filterPanel) }}
            onPress={onToggleFilters} style={{ minHeight: size.touchMin, justifyContent: 'center', alignItems: 'center' }}>
            <Text style={{ ...type.button, color: colours.link }}>
              {filterCount ? t.filtersCount.replace('{count}', String(filterCount)) : t.filters}
            </Text>
          </Pressable>}
          {readyForSearch && filterPanel && <BrowseFilters {...filterPanel} />}
          {(state.kind === 'locating' || loading) && (
            <LoadingState label={loading ? t.loading : t.locating} />
          )}
          {state.kind === 'signedOut' && <ErrorText>{errorText('unauthenticated')}</ErrorText>}
          {state.kind === 'locationError' && <NotAllowedState message={t.locationError} action={<Button quiet label={en.screenState.openSettings} onPress={() => void Linking.openSettings()} />} retry={onRetry} />}
          {state.kind === 'error' && <RequestState error={state.failure ?? state.code} retry={onRetry} prerequisite={{ href: "/choose-role", label: en.screenState.chooseRole, message: en.screenState.workerRoleRequired }} />}
          {state.kind === 'ready' && !state.page.jobs.length && (
            <View accessibilityLiveRegion="polite"><Body>{t.empty}</Body></View>
          )}
        </View>}
        ListFooterComponent={<View style={{ gap: space[4], paddingTop: page?.jobs.length ? space[4] : 0 }}>
          {state.kind === 'ready' && state.page.next_cursor !== null && <Button quiet label={t.loadMore} onPress={onMore} />}
          <Button quiet label={en.myJobs.home} onPress={onHome} />
        </View>}
      />
    </Screen>
  );
}

interface FeedRequest {
  q: string;
  previous?: JobCardsPage;
  filters?: OpenJobsFilters;
}

export default function BrowseJobs() {
  const { token } = useSession();
  const router = useRouter();
  return <BrowseFeed key={token} token={token} onHome={() => router.push('/')} />;
}

function BrowseFeed({ token, onHome }: { token: string | null | undefined; onHome(): void }) {
  const [query, setQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [draft, setDraft] = useState(emptyOpenJobsFilterDraft);
  const [categories, setCategories] = useState<FilterProps['categories']>();
  const [categoryAttempt, setCategoryAttempt] = useState(0);
  const shouldLoadCategories = showFilters && !Array.isArray(categories);

  useEffect(() => {
    if (!token || !shouldLoadCategories) return;
    let active = true;
    listCategories({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      (result) => { if (active) setCategories(result); },
      () => { if (active) setCategories('error'); },
    );
    return () => { active = false; };
  }, [token, shouldLoadCategories, categoryAttempt]);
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

  const focused = useIsFocused();
  useEffect(() => {
    if (!token || !location || !focused) return;
    let active = true;
    const { previous, q, filters } = request;
    browseOpenJobs({ baseUrl: apiBaseUrl, getToken: () => token }, {
      ...location, ...filters, q, cursor: previous?.next_cursor ?? undefined, view: 'card',
    }).then(
      (page) => {
        if (!active) return;
        const jobs = [...(previous?.jobs ?? []), ...page.jobs];
        setState({ kind: 'ready', page: {
          ...page, jobs: Array.from(new Map(jobs.map((job) => [job.id, job])).values()),
        } });
      },
      (error: unknown) => {
        if (active) setState({ kind: 'error', code: error instanceof ApiError ? error.code : 'unknown', page: previous, failure: error instanceof ApiError ? error : undefined });
      },
    );
    return () => { active = false; };
  }, [token, location, request, focused]);

  const load = (next: FeedRequest) => {
    setState({ kind: 'loading', page: next.previous });
    setRequest(next);
  };

  return (
    <BrowseJobsView
      state={token === null ? { kind: 'signedOut' } : state}
      query={query}
      onQuery={setQuery}
      onSearch={() => load({ q: query.trim(), filters: request.filters })}
      onToggleFilters={() => setShowFilters(!showFilters)}
      filterCount={Object.keys(request.filters ?? {}).length}
      filterPanel={showFilters ? {
        draft, categories: categories ?? 'loading', onChange: setDraft,
        // Cursors are not bound to filters, so changing filters starts from the first page.
        onApply: (filters) => { setShowFilters(false); load({ q: query.trim(), filters }); },
        onClear: () => {
          setDraft(emptyOpenJobsFilterDraft);
          setShowFilters(false);
          load({ q: query.trim() });
        },
        onRetryCategories: () => { setCategories('loading'); setCategoryAttempt(categoryAttempt + 1); },
      } : undefined}
      onMore={() => {
        if (state.kind === 'ready' && state.page.next_cursor) load({ ...request, previous: state.page });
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
