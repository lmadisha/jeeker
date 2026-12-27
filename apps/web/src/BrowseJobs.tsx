'use client';

import { ApiError, browseJobsFeed, listCategories } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { emptyOpenJobsFilterDraft, openJobsFilters, OPEN_JOBS_DISTANCE_CHOICES_KM,
  OPEN_JOBS_MAX_QUERY_LENGTH, type Category, type JobInput, type OpenJobCard, type OpenJobsFilterDraft, type OpenJobsFilters, type OpenJobsPage } from '@jeeker/shared';
import { useEffect, useState } from 'react';

import { LoadingState, RequestState, NotAllowedState } from './components/ScreenState';
import { Select } from './components/Select';
import { apiBaseUrl } from './config';
import { getDeviceLocation } from './location';
import { OpenJobList } from './OpenJobList';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Field, Screen, text, Title } from './signin/ui';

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
  filterPanel?: FilterProps;
  filterCount?: number;
  onToggleFilters?(): void;
}

export function BrowseFilters({ draft, categories, onChange, onApply, onClear, onRetryCategories }: FilterProps) {
  const filters = openJobsFilters(draft);
  return (
    <form style={{ display: 'grid', gap: space[3] }} onSubmit={(event) => {
      event.preventDefault();
      const submitted = openJobsFilters(draft);
      if (submitted) onApply(submitted);
    }}>
      <Select label={t.category} value={draft.category} onChange={(category) => onChange({ ...draft, category })}
        options={[{ value: '', label: t.allCategories },
          ...(Array.isArray(categories) ? categories.map(({ id, name }) => ({ value: id, label: name }))
            : draft.category ? [{ value: draft.category, label: t.category }] : [])]} />
      {categories === 'loading' && <LoadingState label={en.postJob.categoriesLoading} rows={1} />}
      {categories === 'error' && <>
        <ErrorText>{en.postJob.loadFailed}</ErrorText>
        <Button quiet label={en.postJob.retry} onClick={onRetryCategories} />
      </>}
      <Select label={t.distance} value={draft.distance} onChange={(distance) => onChange({ ...draft, distance })}
        options={[{ value: '', label: t.any },
          ...OPEN_JOBS_DISTANCE_CHOICES_KM.map((km) => ({ value: String(km), label: t.distanceChoice.replace('{distance}', String(km)) }))]} />
      <Select label={t.date} value={draft.date}
        onChange={(date) => onChange({ ...draft, date: date as OpenJobsFilterDraft['date'] })}
        options={[{ value: '', label: t.any }, { value: 'today', label: t.today }, { value: 'week', label: t.week }]} />
      <Field label={t.minimumPay} inputMode="numeric" value={draft.minimumPay}
        onChange={(event) => onChange({ ...draft, minimumPay: event.target.value })}
        error={filters === null ? t.invalidMinimumPay : undefined} />
      <Button label={t.applyFilters} submit disabled={filters === null} />
      <Button quiet label={t.clear} onClick={onClear} />
    </form>
  );
}

export function BrowseJobsView({ state, query, onQuery, onSearch, onRetry, onMore, filterPanel, filterCount, onToggleFilters }: ViewProps) {
  const page = 'page' in state ? state.page : undefined;
  const loading = state.kind === 'loading';
  const readyForSearch = loading || state.kind === 'ready' || state.kind === 'error';
  return (
    <Screen>
      <Title>{t.title}</Title>
      {readyForSearch && (
        <form onSubmit={(event) => { event.preventDefault(); if (!loading) onSearch(); }}
          style={{ display: 'flex', flexDirection: 'column', gap: space[2] }}>
          <Field label={t.searchLabel} type="search" value={query} maxLength={OPEN_JOBS_MAX_QUERY_LENGTH}
            onChange={(event) => onQuery(event.target.value)} />
          <Button label={t.search} submit disabled={loading} />
        </form>
      )}
      {readyForSearch && onToggleFilters && (
        <button type="button" className="jk-btn" aria-expanded={Boolean(filterPanel)} onClick={onToggleFilters}
          style={{ ...text(type.button), minHeight: size.touchMin, background: c('clear'), color: c('link'), border: 0 }}>
          {filterCount ? t.filtersCount.replace('{count}', String(filterCount)) : t.filters}
        </button>
      )}
      {readyForSearch && filterPanel && <BrowseFilters {...filterPanel} />}
      {(state.kind === 'locating' || loading) && (
        <LoadingState label={loading ? t.loading : t.locating} />
      )}
      {state.kind === 'signedOut' && <ErrorText>{errorText('unauthenticated')}</ErrorText>}
      {state.kind === 'locationError' && <NotAllowedState message={t.locationError} retry={onRetry} />}
      {state.kind === 'error' && <RequestState error={state.failure ?? state.code} retry={onRetry} prerequisite={{ href: "/choose-role", label: en.screenState.chooseRole, message: en.screenState.workerRoleRequired }} />}
      {state.kind === 'ready' && !state.page.jobs.length && <div role="status"><Body>{t.empty}</Body></div>}
      {!!page?.jobs.length && (
        <OpenJobList jobs={page.jobs} />
      )}
      {state.kind === 'ready' && state.page.next_cursor !== null && <Button quiet label={t.loadMore} onClick={onMore} />}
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
  const [location, setLocation] = useState<JobInput['location'] | null>();
  const [locationAttempt, setLocationAttempt] = useState(0);
  const [request, setRequest] = useState<FeedRequest>({ q: '' });
  const [state, setState] = useState<State>({ kind: 'locating' });

  useEffect(() => {
    if (!token) return;
    let active = true;
    const onLocation = (point: JobInput['location'] | null) => {
      if (!active) return;
      setLocation(point);
      setState({ kind: 'loading' });
    };
    if (navigator.onLine) getDeviceLocation(onLocation);
    else onLocation(null);
    return () => { active = false; };
  }, [token, locationAttempt]);

  useEffect(() => {
    if (!token || location === undefined) return;
    let active = true;
    const { previous, q, filters } = request;
    browseJobsFeed({ baseUrl: apiBaseUrl, getToken: () => token }, location, { ...filters, q }, previous).then(
      (page) => {
        if (active) setState(page ? { kind: 'ready', page } : { kind: 'locationError' });
      },
      (error: unknown) => {
        if (active) setState({ kind: 'error', code: error instanceof ApiError ? error.code : 'unknown', page: previous, failure: error instanceof ApiError ? error : undefined });
      },
    );
    return () => { active = false; };
  }, [token, location, request]);

  const retryLocation = () => {
    setLocation(undefined);
    setLocationAttempt((count) => count + 1);
  };

  const load = (next: FeedRequest) => {
    setState({ kind: 'loading', page: next.previous });
    if (!location) retryLocation();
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
          retryLocation();
        } else load({ ...request });
      }}
    />
  );
}
