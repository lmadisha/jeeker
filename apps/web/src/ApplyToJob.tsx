'use client';

import { ApiError, applyToJob, draftApplicationNote, getMe, getOpenJob, newIdempotencyKey } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { formatMoney, MAX_APPLICATION_NOTE_LENGTH, type OpenJobDetail } from '@jeeker/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { LoadingState, RequestState, NotAllowedState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { getDeviceLocation } from './location';
import { JobRequirements } from './JobRequirements';
import { NotVerified } from './NotVerified';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, TextArea, Title } from './signin/ui';

const t = en.browseJobs;

type State =
  | { kind: 'loading' | 'locationError' | 'notFound' | 'alreadyApplied' }
  | { kind: 'sent'; applicationId: string }
  | { kind: 'error' | 'blocked'; code: string }
  | { kind: 'ready'; job: OpenJobDetail; firstName: string | null; sending?: boolean; failed?: boolean };

const applyErrors: Record<string, string> = {
  blocked: en.errors.blocked,
  job_not_open: t.notOpen,
  applications_closed: errorText('applications_closed'),
  offering_missing: errorText('offering_missing'),
  requirement_missing: errorText('requirement_missing'),
  permission_denied: t.applyNotAllowed,
  id_not_verified: errorText('id_not_verified'),
};

/** Where the drafted note stands. `suggested` lasts until the worker edits the text. */
type Draft = 'loading' | 'failed' | 'suggested' | 'rate_limited';

export function ApplyToJobView({ id, state, note, draft, onNote, onDraft, onSend, onRetry }: {
  id: string;
  state: State;
  note: string;
  draft?: Draft;
  onNote?: (note: string) => void;
  onDraft?: () => void;
  onSend?: () => void;
  onRetry?: () => void;
}) {
  const ready = state.kind === 'ready' ? state : null;
  const job = ready?.job;
  const offering = job?.my_offering;
  const unmet = job?.requirements.some(({ status }) => status !== 'approved') ?? false;
  const applicationId = state.kind === 'sent' ? state.applicationId : job?.application_id;
  const back = state.kind === 'sent' || state.kind === 'notFound';
  return (
    <Screen>
      <Title>{t.apply}</Title>
      {job && <Body>{`${job.title} · ${formatMoney(job.price_cents, job.currency)}`}</Body>}
      {ready && job && !job.applied && <>
        {offering ? (
          // ponytail: preview is name and offering numbers only. Photos, clips and badges arrive with the profile tasks.
          <section style={{ display: 'grid', gap: space[2] }}>
            <h2 style={{ ...text(type.title2), margin: 0 }}>{t.applicationPreview}</h2>
            {ready.firstName && <Body>{ready.firstName}</Body>}
            {offering.rate_cents !== null && <Body>{t.offeringRate.replace('{rate}', formatMoney(offering.rate_cents, offering.currency))}</Body>}
            <Body>{t.offeringJobsCompleted.replace('{count}', String(offering.jobs_completed))}</Body>
            <Body>{offering.rating_avg === null ? t.noReviews : t.offeringRating.replace('{rating}', offering.rating_avg.toFixed(1))}</Body>
          </section>
        ) : <NotAllowedState message={errorText('offering_missing')} href="/offerings/add" label={en.forYou.addCategory} />}
        <JobRequirements requirements={job.requirements} />
        {unmet && <ErrorText>{errorText('requirement_missing')}</ErrorText>}
        {ready.sending && <LoadingState label={t.sendingApplication} rows={1} />}
        {draft === 'loading' && <LoadingState label={t.draftingNote} rows={1} />}
        {offering && !note && !ready.sending && !ready.failed &&
          <Button label={draft === 'loading' ? t.draftingNote : t.draftNote} compact disabled={draft === 'loading'} onClick={onDraft} />}
        <TextArea label={t.applicationNote} value={note} maxLength={MAX_APPLICATION_NOTE_LENGTH}
          onChange={(event) => onNote?.(event.target.value)} disabled={!offering || ready.sending || ready.failed || draft === 'loading'} />
        {draft === 'suggested' && note && <Body>{t.draftNoteSuggested}</Body>}
        {draft === 'failed' && <ErrorText>{t.draftNoteFailed}</ErrorText>}
        {draft === 'rate_limited' && <ErrorText>{t.draftNoteRateLimited}</ErrorText>}
        {ready.failed && <ErrorText>{errorText('unknown')}</ErrorText>}
        <Button label={ready.sending ? t.sendingApplication : ready.failed ? en.postJob.retry : t.sendApplication}
          disabled={!offering || unmet || ready.sending || draft === 'loading'} onClick={onSend} />
      </>}
      {state.kind === 'loading' && <LoadingState label={t.loadingDetail} />}
      {state.kind === 'sent' && <div role="status"><Body>{t.applicationSent}</Body></div>}
      {state.kind === 'notFound' && <div role="status"><Body>{t.notOpen}</Body></div>}
      {(state.kind === 'alreadyApplied' || job?.applied) && <div role="status"><Body>{errorText('already_applied')}</Body></div>}
      {applicationId && <Link href={`/chats/${applicationId}`} className="jk-btn" style={{
        ...text(type.button), display: 'inline-flex', alignItems: 'center', minHeight: size.touchMin, color: c('link'),
      }}>{en.chat.message}</Link>}
      {state.kind === 'locationError' && <ErrorText>{t.locationError}</ErrorText>}
      {state.kind === 'blocked' && (state.code === 'id_not_verified' ? <NotVerified /> : <RequestState error={state.code === 'permission_denied' ? state.code : { status: 403, code: state.code }}
        fallback={applyErrors[state.code]} prerequisite={state.code === 'requirement_missing'
          ? { href: '/certificates', label: en.certificates.title } : state.code === 'offering_missing'
            ? { href: '/offerings/add', label: en.forYou.addCategory } : { href: '/browse', label: en.screenState.browseJobs }} />)}
      {state.kind === 'error' && <ErrorText>{errorText(state.code)}</ErrorText>}
      {onRetry && (state.kind === 'locationError' || state.kind === 'error') && (
        <Button label={en.postJob.retry} onClick={onRetry} />
      )}
      <Link href={back ? '/browse' : `/browse/${id}`} className="jk-btn" style={{
        ...text(type.button), display: 'grid', placeItems: 'center', minHeight: size.touchMin, color: c('link'),
      }}>{back ? t.backToBrowse : t.backToJob}</Link>
    </Screen>
  );
}

export default function ApplyToJob() {
  const { token } = useSession();
  const { id } = useParams<{ id: string }>();
  return <Application key={`${id}:${token}`} id={id} token={token} />;
}

function Application({ id, token }: { id: string; token: string | null | undefined }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState<Draft>();
  const [key] = useState(newIdempotencyKey);
  const inFlight = useRef(false);

  useEffect(() => {
    if (!token) return;
    let active = true;
    getDeviceLocation((point) => {
      if (!active) return;
      if (!point) return setState({ kind: 'locationError' });
      const options = { baseUrl: apiBaseUrl, getToken: () => token };
      Promise.all([getOpenJob(options, id, point), getMe(options)]).then(
        ([job, me]) => { if (active) setState({ kind: 'ready', job, firstName: me.first_name ?? null }); },
        (error: unknown) => {
          if (!active) return;
          const code = error instanceof ApiError ? error.code : 'unknown';
          setState(code === 'not_found' ? { kind: 'notFound' } : { kind: 'error', code });
        },
      );
    });
    return () => { active = false; };
  }, [id, token, attempt]);

  async function send() {
    if (!token || state.kind !== 'ready' || state.job.applied || !state.job.my_offering || inFlight.current || draft === 'loading') return;
    inFlight.current = true;
    setState({ ...state, sending: true });
    try {
      const application = await applyToJob({ baseUrl: apiBaseUrl, getToken: () => token }, id, { note }, key);
      setState({ kind: 'sent', applicationId: application.id });
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'unknown';
      if (code === 'not_found') setState({ kind: 'notFound' });
      else if (code === 'already_applied') setState({ kind: 'alreadyApplied' });
      else if (Object.hasOwn(applyErrors, code)) setState({ kind: 'blocked', code });
      else setState({ ...state, sending: false, failed: true });
    } finally {
      inFlight.current = false;
    }
  }

  async function draftNote() {
    if (!token || draft === 'loading') return;
    setDraft('loading');
    try {
      const drafted = await draftApplicationNote({ baseUrl: apiBaseUrl, getToken: () => token }, id);
      setNote(drafted.note);
      setDraft('suggested');
    } catch (error) {
      setDraft(error instanceof ApiError && error.status === 429 && error.code === 'rate_limited' ? 'rate_limited' : 'failed');
    }
  }

  return <ApplyToJobView id={id} note={note} draft={draft} onDraft={() => void draftNote()}
    onNote={(value) => { setNote(value); setDraft(undefined); }} onSend={() => void send()}
    state={token === null ? { kind: 'error', code: 'unauthenticated' } : state}
    onRetry={token ? () => { setState({ kind: 'loading' }); setAttempt(attempt + 1); } : undefined} />;
}
