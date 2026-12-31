'use client';

import { ApiError, getOpenJob } from '@jeeker/api-client';
import { fontFamily, radius, size, type } from '@jeeker/design-tokens';
import { browseDistance, en, errorText } from '@jeeker/i18n';
import { formatMoney, jobStartLabel, type OpenJobDetail } from '@jeeker/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { LoadingState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { getDeviceLocation } from './location';
import { JobRequirements } from './JobRequirements';
import { ReportLink } from './ReportOrBlock';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.browseJobs;

type State =
  | { kind: 'locating' | 'loading' | 'locationError' | 'notFound' }
  | { kind: 'error'; code: string; failure?: ApiError }
  | { kind: 'ready'; job: OpenJobDetail };

export function BrowseJobDetailView({ state, onRetry }: { state: State; onRetry?: () => void }) {
  const job = state.kind === 'ready' ? state.job : null;
  const price = job && formatMoney(job.price_cents, job.currency);
  const priceStyle = { ...text(type.display), fontFamily: fontFamily.displayWeb, margin: 0 };
  return (
    <Screen
      summary={job && <>
        <p style={priceStyle}>{price}</p>
        <p style={{ ...text(type.body), margin: 0, color: c('textSecondary') }}>{t.workerReceives}</p>
      </>}
      action={job && !job.applied && !job.applications_closed && (
        <Link href={`/browse/${job.id}/apply`} className="jk-btn jk-btn-primary" style={{
          ...text(type.button), display: 'grid', placeItems: 'center', minHeight: size.controlLg,
          borderRadius: radius.full, color: c('onAction'), backgroundColor: c('action'),
        }}>{t.apply}</Link>
      )}
    >
      {job && <>
        <Title>{job.title}</Title>
        <p className="jk-no-column" style={priceStyle}>{price}</p>
        <Body>{job.category_name}</Body>
        {job.urgent && <Body>{t.urgent}</Body>}
        <Body>{job.description}</Body>
        <Body>{jobStartLabel(job.starts_at)}</Body>
        {job.area && <Body>{job.area}</Body>}
        <Body>{browseDistance(job.distance_m)}</Body>
        <Body>{t.workersNeeded.replace('{count}', String(job.workers_needed))}</Body>
        <Body>{job.client_rating === null ? t.noReviews : t.clientRating.replace('{rating}', job.client_rating.toFixed(1))}</Body>
        {job.application_id && <Link href={`/chats/${job.application_id}`} className="jk-btn" style={{
          ...text(type.button), display: 'inline-flex', alignItems: 'center', minHeight: size.touchMin, color: c('link'),
        }}>{en.chat.message}</Link>}
        <JobRequirements requirements={job.requirements} />
        <ReportLink targetType="job" targetId={job.id} />
        {(job.applied || job.applications_closed) && <div role="status"><Body>{errorText(job.applied ? 'already_applied' : 'applications_closed')}</Body></div>}
      </>}
      {(state.kind === 'locating' || state.kind === 'loading') && (
        <LoadingState label={state.kind === 'locating' ? t.locating : t.loadingDetail} />
      )}
      {state.kind === 'notFound' && <div role="status"><Body>{t.notOpen}</Body></div>}
      {state.kind === 'locationError' && <ErrorText>{t.locationError}</ErrorText>}
      {state.kind === 'error' && <RequestState error={state.failure ?? state.code} />}
      {onRetry && (state.kind === 'locationError' || state.kind === 'error') && (
        <Button label={en.postJob.retry} onClick={onRetry} />
      )}
      <Link href="/browse" className="jk-btn" style={{
        ...text(type.button), display: 'grid', placeItems: 'center', minHeight: size.touchMin, color: c('link'),
      }}>{t.backToBrowse}</Link>
    </Screen>
  );
}

export default function BrowseJobDetail() {
  const { token } = useSession();
  const { id } = useParams<{ id: string }>();
  return <JobDetails key={`${id}:${token}`} id={id} token={token} />;
}

function JobDetails({ id, token }: { id: string; token: string | null | undefined }) {
  const [state, setState] = useState<State>({ kind: 'locating' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    let active = true;
    const load: Parameters<typeof getDeviceLocation>[0] = (point) => {
      if (!active) return;
      setState({ kind: 'loading' });
      getOpenJob({ baseUrl: apiBaseUrl, getToken: () => token }, id, point).then(
        (job) => { if (active) setState(job ? { kind: 'ready', job } : { kind: 'locationError' }); },
        (error: unknown) => {
          if (!active) return;
          const code = error instanceof ApiError ? error.code : 'unknown';
          setState(code === 'not_found' ? { kind: 'notFound' } : { kind: 'error', code, failure: error instanceof ApiError ? error : undefined });
        },
      );
    };
    if (navigator.onLine) getDeviceLocation(load);
    else load(null);
    return () => { active = false; };
  }, [id, token, attempt]);

  return <BrowseJobDetailView state={token === null ? { kind: 'error', code: 'unauthenticated' } : state}
    onRetry={token ? () => { setState({ kind: 'locating' }); setAttempt(attempt + 1); } : undefined} />;
}
