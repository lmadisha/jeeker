'use client';

import { ApiError, cancelJob, getJob, listMyJobs, newIdempotencyKey, type ClientOptions } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { formatJobStart, formatMoney, type JobDetail, type JobSummary } from '@jeeker/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { RequestState, NotAllowedState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import MainTitle from './MainTitle';
import { useMe } from './me';
import { NotificationBell } from './Notifications';
import { JobAmounts, PostJobForm } from './PostJob';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.myJobs;
const groups = ['open', 'in_review', 'filled', 'completed'] as const;
const codeOf = (error: unknown) => error instanceof ApiError ? error.code : 'unknown';

/** The rail and the sidebar have this button from 640 px. */
function PostButton({ onPost, quiet }: { onPost(): void; quiet?: boolean }) {
  return <div className="jk-phone-only" style={{ display: 'grid' }}><Button quiet={quiet} label={en.signIn.postJob} onClick={onPost} /></div>;
}

export function MyJobsView({ jobs, onOpen, onPost }: {
  jobs: JobSummary[]; onOpen(id: string): void; onPost(): void;
}) {
  const visible = groups.map((status) => ({ status, jobs: jobs.filter((job) => job.status === status) }));
  return (
    <Screen>
      <MainTitle action={<NotificationBell />}>{t.title}</MainTitle>
      <PostButton onPost={onPost} />
      {visible.every((group) => group.jobs.length === 0) && <Body>{t.empty}</Body>}
      {visible.map(({ status, jobs: items }) => items.length > 0 && (
        <section key={status}>
          <h2 style={{ ...text(type.title3), margin: 0 }}>{t.statuses[status]}</h2>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: space[2], paddingTop: space[2] }}>
            {items.map((job) => (
              <li key={job.id}>
                <button type="button" className="jk-btn" onClick={() => onOpen(job.id)} style={{
                  ...text(type.bodyLg), textAlign: 'left', display: 'grid', gap: space[1], width: '100%',
                  minHeight: size.touchMin, padding: space[3], border: `1px solid ${c('borderStrong')}`,
                  borderRadius: radius.md, backgroundColor: c('canvas'), color: c('text'),
                }}>
                  <strong>{job.title}</strong>
                  <time dateTime={job.starts_at} style={{ color: c('textSecondary') }}>{formatJobStart(job.starts_at)}</time>
                  <span>{formatMoney(job.price_cents, job.currency)} · {t.statuses[job.status]}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Screen>
  );
}

export function JobDetailView({ job, onEdit, onCancel, cancelling }: {
  job: JobDetail; onEdit(): void; onCancel(): void; cancelling?: boolean;
}) {
  const editable = !job.has_booking && (job.status === 'open' || job.status === 'in_review');
  const cancellable = !job.has_booking && job.status === 'open';
  return (
    <>
      <Body>{t.statuses[job.status]}</Body>
      <Title>{job.title}</Title>
      <p style={{ ...text(type.bodyLg), margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{job.description}</p>
      <Body>{formatJobStart(job.starts_at)}</Body>
      {job.area && <Body>{job.area}</Body>}
      <Body>{job.address}</Body>
      <Body>{t.workers.replace('{count}', String(job.workers_needed))}</Body>
      <Link href={`/jobs/${job.id}/applicants`} className="jk-btn" style={{
        ...text(type.button), display: 'flex', alignItems: 'center', minHeight: size.touchMin, color: c('link'),
      }}>{en.applicants.count.replace('{count}', String(job.applicant_count))}</Link>
      {job.applicant_cap != null && <Body>{t.applicantLimit.replace('{count}', String(job.applicant_cap))}</Body>}
      {cancellable && job.applicant_cap != null && job.applicant_count >= job.applicant_cap && <Body>{t.limitReached}</Body>}
      <JobAmounts cents={job.price_cents} />
      {editable && <Button label={t.edit} disabled={cancelling} onClick={onEdit} />}
      {cancellable && <Button action="write" quiet label={cancelling ? t.cancelling : t.cancel} disabled={cancelling} onClick={onCancel} />}
    </>
  );
}

export function MyJobsPage() {
  const { token } = useSession();
  const router = useRouter();
  return <JobList key={token} token={token} onOpen={(id) => router.push(`/jobs/${id}`)}
    onPost={() => router.push('/post-job')} />;
}

function JobList({ token, onOpen, onPost }: {
  token: string | null | undefined; onOpen(id: string): void; onPost(): void;
}) {
  const { me } = useMe();
  const [result, setResult] = useState<JobSummary[] | string | ApiError>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token) return;
    let active = true;
    listMyJobs({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      (jobs) => { if (active) setResult(jobs); },
      (error: unknown) => { if (active) setResult(error instanceof ApiError ? error : codeOf(error)); },
    );
    return () => { active = false; };
  }, [token, attempt]);

  if (Array.isArray(result)) return <MyJobsView jobs={result} onOpen={onOpen} onPost={onPost} />;
  const error = token === null ? 'unauthenticated' : result;
  const refused = error instanceof ApiError && error.status === 403;
  // Someone who is not a client gets the "not allowed" state alone.
  const client = me ? me.types.includes('client') : !refused;
  return (
    <Screen>
      <MainTitle action={<NotificationBell />}>{t.title}</MainTitle>
      {/* That state has a filled button of its own, and a screen has one (docs/design.md 1.3). */}
      {client && <PostButton onPost={onPost} quiet={refused} />}
      <RequestState error={error} loading={!error} label={t.loading} prerequisite={{ href: "/choose-role", label: en.screenState.chooseRole, message: en.screenState.clientRoleRequired }}
        retry={token ? () => { setResult(undefined); setAttempt((n) => n + 1); } : undefined} />
    </Screen>
  );
}

export function JobDetailPage() {
  const { token } = useSession();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  return <JobDetails key={`${id}:${token}`} id={id} token={token} onBack={() => router.replace('/jobs')} />;
}

function JobDetails({ id, token, onBack }: { id: string; token: string | null | undefined; onBack(): void }) {
  const [result, setResult] = useState<JobDetail | string | ApiError>();
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const cancelKey = useRef<string | undefined>(undefined);
  const client: ClientOptions = { baseUrl: apiBaseUrl, getToken: () => token ?? null };

  useEffect(() => {
    if (!token) return;
    let active = true;
    getJob({ baseUrl: apiBaseUrl, getToken: () => token }, id).then(
      (job) => { if (active) setResult(job); },
      (error: unknown) => { if (active) setResult(error instanceof ApiError ? error : codeOf(error)); },
    );
    return () => { active = false; };
  }, [token, id, attempt]);

  const reload = (problem?: string) => {
    setNotice(problem);
    setEditing(false);
    setResult(undefined);
    setAttempt((previous) => previous + 1);
  };

  const cancel = async () => {
    if (cancelling || !window.confirm(t.confirmCancel)) return;
    setCancelling(true);
    setNotice(undefined);
    const key = cancelKey.current ??= newIdempotencyKey();
    try {
      await cancelJob(client, id, key);
      cancelKey.current = undefined;
      reload();
    } catch (error) {
      const code = codeOf(error);
      if (code !== 'network_error') cancelKey.current = undefined;
      if (code === 'job_not_open' || code === 'not_found') reload(code);
      else setNotice(code);
    } finally {
      setCancelling(false);
    }
  };

  const job = typeof result === 'object' && !(result instanceof ApiError) ? result : undefined;
  const error = token === null ? 'unauthenticated' : typeof result === 'string' || result instanceof ApiError ? result : undefined;
  // The job may have changed elsewhere since it was read, and the next edit starts from the saved one.
  if (job && editing) return <PostJobForm client={client} onDone={() => reload()}
    editing={{ job, onSaved: () => reload(), onUnavailable: () => reload('job_not_open') }} />;
  return (
    <Screen>
      {notice && notice !== (error instanceof ApiError ? error.code : error) && (notice === 'job_not_open'
        ? <NotAllowedState message={errorText(notice)} href="/jobs" label={t.backToJobs} />
        : <ErrorText>{errorText(notice)}</ErrorText>)}
      {job ? <JobDetailView job={job} cancelling={cancelling} onEdit={() => setEditing(true)} onCancel={() => void cancel()} /> : (
        <>
          <Title>{t.detail}</Title>
          <RequestState error={error} loading={!error} label={t.loadingDetail}
            prerequisite={{ href: '/jobs', label: t.title }}
            retry={token && (error instanceof ApiError ? error.code : error) !== 'not_found' ? () => reload() : undefined} />
        </>
      )}
      <Button quiet label={t.backToJobs} onClick={onBack} />
    </Screen>
  );
}
