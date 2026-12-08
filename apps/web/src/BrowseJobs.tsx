'use client';

import { ApiError, browseOpenJobs } from '@jeeker/api-client';
import { space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { formatJobStart, formatMoney, OPEN_JOBS_MAX_QUERY_LENGTH, type JobInput, type OpenJobsPage } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { apiBaseUrl } from './config';
import { getDeviceLocation } from './location';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Field, Screen, text, Title } from './signin/ui';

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

export function BrowseJobsView({ state, query, onQuery, onSearch, onRetry, onMore, onHome }: ViewProps) {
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
            <li key={job.id} style={{ display: 'grid', gap: space[1], paddingBlock: space[3], borderBottom: `1px solid ${c('borderStrong')}` }}>
              <h2 style={{ ...text(type.label), margin: 0 }}>{job.title}</h2>
              <Body>{job.category_name}</Body>
              <Body>{formatJobStart(job.starts_at)}</Body>
              <Body>{formatMoney(job.price_cents, job.currency)}</Body>
              <Body>{distanceLabel(job.distance_m)}</Body>
              {job.urgent && <Body>{t.urgent}</Body>}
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
