import { ApiError, applyToJob, draftApplicationNote, getMe, getOpenJob, newIdempotencyKey, type OfflineQueue } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { en, errorText, jobRowDetails } from '@jeeker/i18n';
import { formatMoney, jobStartLabel, MAX_APPLICATION_NOTE_LENGTH, type OpenJobDetail } from '@jeeker/shared';
import { Link, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { LoadingState, RequestState, NotAllowedState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { getDeviceLocation } from './location';
import { JobRequirements } from './JobRequirements';
import { useQueueSnapshot } from './offline-writes';
import { JobHeading } from './OpenJobRow';
import { useSession } from './session';
import { NotVerified } from './NotVerified';
import { Body, Button, ErrorText, Field, Screen, Title, useTheme } from './signin/ui';

const t = en.browseJobs;

type State =
  | { kind: 'loading' | 'denied' | 'unavailable' | 'notFound' | 'alreadyApplied' }
  | { kind: 'sent'; applicationId: string }
  | { kind: 'error' | 'blocked'; code: string }
  | { kind: 'ready'; job: OpenJobDetail; firstName: string | null; sending?: boolean; failed?: boolean; failureCode?: string };

const applyErrors: Record<string, string> = {
  blocked: en.errors.blocked,
  job_not_open: t.notOpen,
  applications_closed: errorText('applications_closed'),
  offering_missing: errorText('offering_missing'),
  requirement_missing: errorText('requirement_missing'),
  permission_denied: t.applyNotAllowed,
  id_not_verified: errorText('id_not_verified'),
  email_unverified: errorText('email_unverified'),
};

/** Where the drafted note stands. `suggested` lasts until the worker edits the text. */
type Draft = 'loading' | 'failed' | 'suggested' | 'rate_limited';

function ApplyToJobView({ id, state, note, draft, queued, onNote, onDraft, onSend, onRetry }: {
  id: string;
  state: State;
  note: string;
  draft?: Draft;
  queued?: boolean;
  onNote?: (note: string) => void;
  onDraft: () => void;
  onSend: () => void;
  onRetry?: () => void;
}) {
  const { colours } = useTheme();
  const ready = state.kind === 'ready' ? state : null;
  const job = ready?.job;
  const offering = job?.my_offering;
  const unmet = job?.requirements.some(({ status }) => status !== 'approved') ?? false;
  const applicationId = state.kind === 'sent' ? state.applicationId : job?.application_id;
  const back = state.kind === 'sent' || state.kind === 'notFound';
  return (
    <Screen toEnd={Boolean(ready?.failed && !ready.sending)} action={ready && job && !job.applied && !queued ? (
      <Button action="apply" label={ready.sending ? t.sendingApplication : ready.failed ? en.postJob.retry : t.sendApplication}
        disabled={!offering || unmet || ready.sending || draft === 'loading'} onPress={onSend} />
    ) : null}>
      <Title>{t.apply}</Title>
      {job && <View style={{ gap: space[1] }}>
        <JobHeading job={job} />
        <Text style={{ ...type.body, color: colours.textSecondary }}>{jobRowDetails({ start: jobStartLabel(job.starts_at), area: job.area })}</Text>
      </View>}
      {queued && <Body live>{en.offlineQueue.applicationWaiting}</Body>}
      {ready && job && !job.applied && !queued && <>
        {offering ? (
          // ponytail: preview is name and offering numbers only. Photos, clips and badges arrive with the profile tasks.
          <View style={{ gap: space[2] }}>
            <Text accessibilityRole="header" style={{ ...type.title2, color: colours.text }}>{t.applicationPreview}</Text>
            {ready.firstName && <Body>{ready.firstName}</Body>}
            {offering.rate_cents !== null && <Body>{t.offeringRate.replace('{rate}', formatMoney(offering.rate_cents, offering.currency))}</Body>}
            <Body>{t.offeringJobsCompleted.replace('{count}', String(offering.jobs_completed))}</Body>
            <Body>{offering.rating_avg === null ? t.noReviews : t.offeringRating.replace('{rating}', offering.rating_avg.toFixed(1))}</Body>
          </View>
        ) : <NotAllowedState message={errorText('offering_missing')} href="/offerings/add" label={en.forYou.addCategory} />}
        <JobRequirements requirements={job.requirements} />
        {unmet && <ErrorText>{errorText('requirement_missing')}</ErrorText>}
        {ready.sending && <LoadingState label={t.sendingApplication} rows={1} />}
        {draft === 'loading' && <LoadingState label={t.draftingNote} rows={1} />}
        {offering && !note && !ready.sending && !ready.failed &&
          <Button action="write" label={draft === 'loading' ? t.draftingNote : t.draftNote} compact disabled={draft === 'loading'} onPress={onDraft} />}
        <Field label={t.applicationNote} value={note} maxLength={MAX_APPLICATION_NOTE_LENGTH}
          multiline textAlignVertical="top" style={{ minHeight: size.controlLg * 2, paddingVertical: space[3] }}
          onChangeText={onNote} editable={Boolean(offering) && !ready.sending && !ready.failed && draft !== 'loading'} />
        {draft === 'suggested' && note && <Body>{t.draftNoteSuggested}</Body>}
        {draft === 'failed' && <ErrorText>{t.draftNoteFailed}</ErrorText>}
        {draft === 'rate_limited' && <ErrorText>{t.draftNoteRateLimited}</ErrorText>}
        {ready.failed && <ErrorText>{errorText(ready.failureCode ?? 'unknown')}</ErrorText>}
      </>}
      {state.kind === 'loading' && <LoadingState label={t.loadingDetail} />}
      {state.kind === 'sent' && <View accessibilityLiveRegion="polite"><Body>{t.applicationSent}</Body></View>}
      {state.kind === 'notFound' && <View accessibilityLiveRegion="polite"><Body>{t.notOpen}</Body></View>}
      {(state.kind === 'alreadyApplied' || job?.applied) && <View accessibilityLiveRegion="polite"><Body>{errorText('already_applied')}</Body></View>}
      {applicationId && <Link href={{ pathname: '/chats/[applicationId]', params: { applicationId } }} asChild>
        <Pressable accessibilityRole="link" style={{ minHeight: size.touchMin, justifyContent: 'center' }}>
          <Text style={{ ...type.button, color: colours.link }}>{en.chat.message}</Text>
        </Pressable>
      </Link>}
      {state.kind === 'denied' && <ErrorText>{t.locationError}</ErrorText>}
      {state.kind === 'unavailable' && <ErrorText>{en.screenState.locationUnavailable}</ErrorText>}
      {state.kind === 'blocked' && (state.code === 'id_not_verified' ? <NotVerified /> : <RequestState error={state.code === 'permission_denied' ? state.code : { status: 403, code: state.code }}
        fallback={applyErrors[state.code]} prerequisite={state.code === 'requirement_missing'
          ? { href: '/certificates', label: en.certificates.title } : state.code === 'offering_missing'
            ? { href: '/offerings/add', label: en.forYou.addCategory } : { href: '/browse', label: en.screenState.browseJobs }} />)}
      {state.kind === 'error' && <ErrorText>{errorText(state.code)}</ErrorText>}
      {onRetry && (state.kind === 'denied' || state.kind === 'unavailable' || state.kind === 'error') && (
        <Button label={en.postJob.retry} onPress={onRetry} />
      )}
      <Link href={back ? '/browse' : `/browse/${id}`} dismissTo asChild>
        <Pressable accessibilityRole="link" style={{ minHeight: size.touchMin, justifyContent: 'center', alignItems: 'center' }}>
          <Text style={{ ...type.button, color: colours.link }}>{back ? t.backToBrowse : t.backToJob}</Text>
        </Pressable>
      </Link>
    </Screen>
  );
}

export default function ApplyToJob() {
  const { token, offlineQueue } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Application key={`${id}:${token}`} id={id} token={token} queue={offlineQueue} />;
}

function Application({ id, token, queue }: { id: string; token: string | null | undefined; queue?: OfflineQueue }) {
  const router = useRouter();
  const offline = useQueueSnapshot(queue);
  const queued = offline.waiting.some((entry) => entry.kind === 'apply' && entry.target === id);
  const accepted = offline.sent.find((entry) => entry.kind === 'apply' && entry.target === id);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState<Draft>();
  const [key] = useState(newIdempotencyKey);
  const inFlight = useRef(false);
  const sent = state.kind === 'sent' || !!accepted;

  useFocusEffect(useCallback(() => {
    if (!token || sent || inFlight.current) return;
    setState({ kind: 'loading' });
    let active = true;
    void getDeviceLocation().then((point) => {
      if (!active) return;
      const options = { baseUrl: apiBaseUrl, getToken: () => token };
      Promise.all([getOpenJob(options, id, typeof point === 'string' ? null : point), getMe(options)]).then(
        ([job, me]) => {
          if (!active) return;
          if (job?.applications_closed && !job.applied) setState({ kind: 'blocked', code: 'applications_closed' });
          else setState(job ? { kind: 'ready', job, firstName: me.first_name ?? null } : { kind: point === 'denied' ? 'denied' : 'unavailable' });
        },
        (error: unknown) => {
          if (!active) return;
          const code = error instanceof ApiError ? error.code : 'unknown';
          setState(code === 'not_found' ? { kind: 'notFound' } : { kind: 'error', code });
        },
      );
    });
    return () => { active = false; };
  }, [id, token, attempt, sent]));

  async function send() {
    if (!token || state.kind !== 'ready' || state.job.applied || queued || !state.job.my_offering || inFlight.current || draft === 'loading') return;
    inFlight.current = true;
    setState({ ...state, sending: true });
    try {
      const submit = () => applyToJob({ baseUrl: apiBaseUrl, getToken: () => token }, id, { note }, key);
      const application = queue ? await queue.submit({ key, target: id, kind: 'apply', note }, submit) : await submit();
      setState(application ? { kind: 'sent', applicationId: application.id } : { ...state, sending: false });
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'unknown';
      if (code === 'phone_required') {
        setState({ ...state, sending: false });
        router.push('/add-phone');
      } else if (code === 'not_found') setState({ kind: 'notFound' });
      else if (code === 'already_applied') setState({ kind: 'alreadyApplied' });
      else if (Object.hasOwn(applyErrors, code)) setState({ kind: 'blocked', code });
      else setState({ ...state, sending: false, failed: true, failureCode: code === 'offline_queue_unavailable' || code === 'rate_limited' ? code : undefined });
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
      const code = error instanceof ApiError ? error.code : 'unknown';
      if (code === 'already_applied' || code === 'applications_closed') {
        setState(code === 'already_applied' ? { kind: 'alreadyApplied' } : { kind: 'blocked', code });
        setDraft(undefined);
      } else {
        setDraft(error instanceof ApiError && error.status === 429 && code === 'rate_limited' ? 'rate_limited' : 'failed');
      }
    }
  }

  return <ApplyToJobView id={id} note={note} draft={draft} queued={queued} onDraft={() => void draftNote()}
    onNote={(value) => { setNote(value); setDraft(undefined); }} onSend={() => void send()}
    state={accepted?.kind === 'apply' ? { kind: 'sent', applicationId: accepted.applicationId }
      : token === null ? { kind: 'error', code: 'unauthenticated' } : state}
    onRetry={token ? () => setAttempt((previous) => previous + 1) : undefined} />;
}
