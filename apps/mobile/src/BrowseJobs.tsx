import { ApiError, browseJobsFeed, listCategories } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { emptyOpenJobsFilterDraft, openJobsFilters, OPEN_JOBS_DISTANCE_CHOICES_KM,
  OPEN_JOBS_MAX_QUERY_LENGTH, type Category, type OpenJobCard, type OpenJobsFilterDraft, type OpenJobsFilters, type OpenJobsPage } from '@jeeker/shared';
import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { LoadingState, RequestState, NotAllowedState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { getDeviceLocation } from './location';
import { OpenJobRow } from './OpenJobRow';
import { useSession } from './session';

import { Body, Button, ErrorText, Field, Screen, Title, useTheme } from './signin/ui';

const t = en.browseJobs;
type JobCardsPage = OpenJobsPage<OpenJobCard>;

type State =
  | { kind: 'locating' | 'denied' | 'unavailable' | 'signedOut' }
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

function BrowseJobsView({ state, query, onQuery, onSearch, onRetry, onMore, filterPanel, filterCount, onToggleFilters }: ViewProps) {
  const { colours } = useTheme();
  const page = 'page' in state ? state.page : undefined;
  const loading = state.kind === 'loading';
  const readyForSearch = loading || state.kind === 'ready' || state.kind === 'error';
  return (
    <Screen tab>
      <FlatList
        data={page?.jobs}
        keyExtractor={(job) => job.id}
        renderItem={({ item }) => <OpenJobRow job={item} />}
        initialNumToRender={6}
        windowSize={7}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        // The rows run to both edges of the screen. The header and the footer keep the page margin.
        style={{ marginHorizontal: -size.screenMargin }}
        contentContainerStyle={{ paddingBottom: space[6] }}
        ListHeaderComponent={<View style={{ gap: space[4], paddingBottom: space[4], paddingHorizontal: size.screenMargin }}>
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
          {(state.kind === 'denied' || state.kind === 'unavailable') && <NotAllowedState
            message={state.kind === 'denied' ? t.locationError : en.screenState.locationUnavailable}
            action={state.kind === 'denied' ? <Button quiet label={en.screenState.openSettings} onPress={() => void Linking.openSettings()} /> : undefined}
            retry={onRetry} />}
          {state.kind === 'error' && <RequestState error={state.failure ?? state.code} retry={onRetry} prerequisite={{ href: "/choose-role", label: en.screenState.chooseRole, message: en.screenState.workerRoleRequired }} />}
          {state.kind === 'ready' && !state.page.jobs.length && (
            <View accessibilityLiveRegion="polite"><Body>{t.empty}</Body></View>
          )}
        </View>}
        ListFooterComponent={<View style={{ gap: space[4], paddingTop: page?.jobs.length ? space[4] : 0, paddingHorizontal: size.screenMargin }}>
          {state.kind === 'ready' && state.page.next_cursor !== null && <Button quiet label={t.loadMore} onPress={onMore} />}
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
  return <BrowseFeed key={token} token={token} />;
}

function BrowseFeed({ token }: { token: string | null | undefined }) {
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
  const [location, setLocation] = useState<Awaited<ReturnType<typeof getDeviceLocation>>>();
  const [locationAttempt, setLocationAttempt] = useState(0);
  const [request, setRequest] = useState<FeedRequest>({ q: '' });
  const [state, setState] = useState<State>({ kind: 'locating' });

  useEffect(() => {
    if (!token) return;
    let active = true;
    void getDeviceLocation().then((point) => {
      if (!active) return;
      setLocation(point);
      setState({ kind: 'loading' });
    });
    return () => { active = false; };
  }, [token, locationAttempt]);

  const focused = useIsFocused();
  useEffect(() => {
    if (!token || location === undefined || !focused) return;
    let active = true;
    const { previous, q, filters } = request;
    browseJobsFeed({ baseUrl: apiBaseUrl, getToken: () => token }, typeof location === 'string' ? null : location, { ...filters, q }, previous).then(
      (page) => {
        if (active) setState(page ? { kind: 'ready', page } : { kind: location === 'denied' ? 'denied' : 'unavailable' });
      },
      (error: unknown) => {
        if (active) setState({ kind: 'error', code: error instanceof ApiError ? error.code : 'unknown', page: previous, failure: error instanceof ApiError ? error : undefined });
      },
    );
    return () => { active = false; };
  }, [token, location, request, focused]);

  const retryLocation = () => {
    setLocation(undefined);
    setLocationAttempt((count) => count + 1);
  };

  const load = (next: FeedRequest) => {
    setState({ kind: 'loading', page: next.previous });
    if (!location || typeof location === 'string') retryLocation();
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
        if (state.kind === 'denied' || state.kind === 'unavailable') {
          setState({ kind: 'locating' });
          retryLocation();
        } else load({ ...request });
      }}
    />
  );
}
