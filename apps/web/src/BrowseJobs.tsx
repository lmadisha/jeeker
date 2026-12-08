'use client';

import { ApiError, browseOpenJobs, listCategories } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { browseDistance, en, errorText } from '@jeeker/i18n';
import { emptyOpenJobsFilterDraft, formatJobStart, formatMoney, openJobsFilters, OPEN_JOBS_DISTANCE_CHOICES_KM,
  OPEN_JOBS_MAX_QUERY_LENGTH, type Category, type JobInput, type OpenJobsFilterDraft, type OpenJobsFilters, type OpenJobsPage } from '@jeeker/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type CSSProperties } from 'react';

import { apiBaseUrl } from './config';
import { getDeviceLocation } from './location';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Field, fieldSurface, Screen, text, Title } from './signin/ui';

const t = en.browseJobs;

type State =
  | { kind: 'locating' | 'locationError' | 'signedOut' }
  | { kind: 'loading'; page?: OpenJobsPage }
  | { kind: 'error'; code: string; page?: OpenJobsPage }
  | { kind: 'ready'; page: OpenJobsPage };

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

export function BrowseFilters({ draft, categories, onChange, onApply, onClear, onRetryCategories }: FilterProps) {
  const filters = openJobsFilters(draft);
  const fieldStyle = { display: 'grid', gap: space[2], ...text(type.label) };
  return (
    <form style={{ display: 'grid', gap: space[3] }} onSubmit={(event) => {
      event.preventDefault();
      const submitted = openJobsFilters(draft);
      if (submitted) onApply(submitted);
    }}>
      <label style={fieldStyle}>
        {t.category}
        <select className="jk-field-trigger" style={fieldSurface()} value={draft.category}
          onChange={(event) => onChange({ ...draft, category: event.target.value })}>
          <option value="">{t.allCategories}</option>
          {Array.isArray(categories) ? categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)
            : draft.category && <option value={draft.category}>{t.category}</option>}
        </select>
      </label>
      {categories === 'loading' && <div role="status"><Body>{en.postJob.categoriesLoading}</Body></div>}
      {categories === 'error' && <>
        <ErrorText>{en.postJob.loadFailed}</ErrorText>
        <Button quiet label={en.postJob.retry} onClick={onRetryCategories} />
      </>}
      <label style={fieldStyle}>
        {t.distance}
        <select className="jk-field-trigger" style={fieldSurface()} value={draft.distance}
          onChange={(event) => onChange({ ...draft, distance: event.target.value })}>
          <option value="">{t.any}</option>
          {OPEN_JOBS_DISTANCE_CHOICES_KM.map((km) => <option key={km} value={km}>{t.distanceChoice.replace('{distance}', String(km))}</option>)}
        </select>
      </label>
      <label style={fieldStyle}>
        {t.date}
        <select className="jk-field-trigger" style={fieldSurface()} value={draft.date}
          onChange={(event) => onChange({ ...draft, date: event.target.value as OpenJobsFilterDraft['date'] })}>
          <option value="">{t.any}</option>
          <option value="today">{t.today}</option>
          <option value="week">{t.week}</option>
        </select>
      </label>
      <Field label={t.minimumPay} inputMode="numeric" value={draft.minimumPay}
        onChange={(event) => onChange({ ...draft, minimumPay: event.target.value })}
        error={filters === null ? t.invalidMinimumPay : undefined} />
      <Button label={t.applyFilters} submit disabled={filters === null} />
      <Button quiet label={t.clear} onClick={onClear} />
    </form>
  );
}

export function BrowseJobsView({ state, query, onQuery, onSearch, onRetry, onMore, onHome, filterPanel, filterCount, onToggleFilters }: ViewProps) {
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
          style={{ ...text(type.button), minHeight: size.touchMin, background: 'transparent', color: c('link'), border: 0 }}>
          {filterCount ? t.filtersCount.replace('{count}', String(filterCount)) : t.filters}
        </button>
      )}
      {readyForSearch && filterPanel && <BrowseFilters {...filterPanel} />}
      {(state.kind === 'locating' || loading) && (
        <div role="status"><Body>{loading ? t.loading : t.locating}</Body></div>
      )}
      {state.kind === 'signedOut' && <ErrorText>{errorText('unauthenticated')}</ErrorText>}
      {state.kind === 'locationError' && <ErrorText>{t.locationError}</ErrorText>}
      {state.kind === 'error' && <ErrorText>{errorText(state.code)}</ErrorText>}
      {(state.kind === 'locationError' || state.kind === 'error') && <Button quiet label={en.postJob.retry} onClick={onRetry} />}
      {state.kind === 'ready' && !state.page.jobs.length && <div role="status"><Body>{t.empty}</Body></div>}
      {!!page?.jobs.length && (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {page.jobs.map((job) => (
            <li key={job.id} style={{ borderBottom: `1px solid ${c('borderStrong')}` }}>
              <Link href={`/browse/${job.id}`} className="jk-btn jk-btn-secondary" style={{
                display: 'grid', gap: space[1], minHeight: space[16], paddingBlock: space[3],
                textDecoration: 'none', color: c('text'), '--jk-secondary-hover': c('surface'),
              } as CSSProperties}>
                <h2 style={{ ...text(type.label), margin: 0 }}>{job.title}</h2>
                <Body>{job.category_name}</Body>
                <Body>{formatJobStart(job.starts_at)}</Body>
                <Body>{formatMoney(job.price_cents, job.currency)}</Body>
                <Body>{browseDistance(job.distance_m)}</Body>
                {job.urgent && <Body>{t.urgent}</Body>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {state.kind === 'ready' && state.page.next_cursor !== null && <Button quiet label={t.loadMore} onClick={onMore} />}
      <Button quiet label={en.myJobs.home} onClick={onHome} />
    </Screen>
  );
}

interface FeedRequest {
  q: string;
  previous?: OpenJobsPage;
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
    getDeviceLocation((point) => {
      if (!active) return;
      setLocation(point);
      setState(point ? { kind: 'loading' } : { kind: 'locationError' });
    });
    return () => { active = false; };
  }, [token, locationAttempt]);

  useEffect(() => {
    if (!token || !location) return;
    let active = true;
    const { previous, q, filters } = request;
    browseOpenJobs({ baseUrl: apiBaseUrl, getToken: () => token }, {
      ...location, ...filters, q, cursor: previous?.next_cursor ?? undefined,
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
