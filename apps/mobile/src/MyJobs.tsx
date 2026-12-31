import { ApiError, cancelJob, getJob, listMyJobs, newIdempotencyKey, type ClientOptions } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { formatJobStart, formatMoney, type JobDetail, type JobSummary } from '@jeeker/shared';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';

import { RequestState, NotAllowedState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import MainTitle from './MainTitle';
import { useMe } from './me';
import { NotificationBell } from './Notifications';
import PostJob, { JobAmounts } from './PostJob';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, Title, useTheme } from './signin/ui';

const t = en.myJobs;
const groups = ['open', 'in_review', 'filled', 'completed'] as const;
const codeOf = (error: unknown) => error instanceof ApiError ? error.code : 'unknown';

function MyJobsView({ jobs, client, onOpen, onPost }: {
  jobs: JobSummary[]; client: boolean; onOpen(id: string): void; onPost(): void;
}) {
  const { colours } = useTheme();
  const visible = groups.map((status) => ({ status, jobs: jobs.filter((job) => job.status === status) }));
  return (
    <Screen tab>
      <ScrollView contentContainerStyle={{ gap: space[4], paddingBottom: space[6] }}>
        <MainTitle action={<NotificationBell />}>{t.title}</MainTitle>
        {client && <Button label={en.signIn.postJob} onPress={onPost} />}
        {visible.every((group) => group.jobs.length === 0) && <Body>{t.empty}</Body>}
        {visible.map(({ status, jobs: items }) => items.length > 0 && (
          <View key={status} style={{ gap: space[2] }}>
            <Text accessibilityRole="header" style={{ ...type.title3, fontFamily: fontFamily.display, color: colours.text }}>
              {t.statuses[status]}
            </Text>
            {items.map((job) => (
              <Pressable key={job.id} accessibilityRole="button" onPress={() => onOpen(job.id)} style={({ pressed }) => ({
                gap: space[1], minHeight: size.touchMin, padding: space[3], borderWidth: 1,
                borderColor: colours.borderStrong, borderRadius: radius.md,
                backgroundColor: pressed ? colours.surface : colours.canvas,
              })}>
                <Text style={{ ...type.label, fontFamily: fontFamily.text, color: colours.text }}>{job.title}</Text>
                <Body>{formatJobStart(job.starts_at)}</Body>
                <Body>{`${formatMoney(job.price_cents, job.currency)} · ${t.statuses[job.status]}`}</Body>
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}

function JobDetailView({ job, onEdit, onCancel, onApplicants, cancelling }: {
  job: JobDetail; onEdit(): void; onCancel(): void; onApplicants(): void; cancelling: boolean;
}) {
  const editable = !job.has_booking && (job.status === 'open' || job.status === 'in_review');
  const cancellable = !job.has_booking && job.status === 'open';
  return (
    <>
      <Body>{t.statuses[job.status]}</Body>
      <Title>{job.title}</Title>
      <Body secondary={false}>{job.description}</Body>
      <Body>{formatJobStart(job.starts_at)}</Body>
      {job.area && <Body>{job.area}</Body>}
      <Body>{job.address}</Body>
      <Body>{t.workers.replace('{count}', String(job.workers_needed))}</Body>
      <Button quiet label={en.applicants.count.replace('{count}', String(job.applicant_count))} onPress={onApplicants} />
      {job.applicant_cap != null && <Body>{t.applicantLimit.replace('{count}', String(job.applicant_cap))}</Body>}
      {cancellable && job.applicant_cap != null && job.applicant_count >= job.applicant_cap && <Body>{t.limitReached}</Body>}
      <JobAmounts cents={job.price_cents} />
      {editable && <Button label={t.edit} disabled={cancelling} onPress={onEdit} />}
      {cancellable && <Button action="write" quiet label={cancelling ? t.cancelling : t.cancel} disabled={cancelling} onPress={onCancel} />}
    </>
  );
}

export function MyJobsPage() {
  const { token } = useSession();
  const router = useRouter();
  return <JobList key={token} token={token} onOpen={(id) => router.push({ pathname: '/jobs/[id]', params: { id } })}
    onPost={() => router.push('/post-job')} />;
}

function JobList({ token, onOpen, onPost }: {
  token: string | null | undefined; onOpen(id: string): void; onPost(): void;
}) {
  const { me } = useMe();
  const [result, setResult] = useState<JobSummary[] | string | ApiError>();
  const focused = useIsFocused();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token || !focused) return;
    let active = true;
    listMyJobs({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      (jobs) => { if (active) setResult(jobs); },
      (error: unknown) => { if (active) setResult(error instanceof ApiError ? error : codeOf(error)); },
    );
    return () => { active = false; };
  }, [token, attempt, focused]);

  const error = token === null ? 'unauthenticated' : Array.isArray(result) ? undefined : result;
  const refused = error instanceof ApiError && error.status === 403;
  // Someone who is not a client gets the "not allowed" state alone.
  const client = me ? me.types.includes('client') : !refused;
  if (Array.isArray(result)) return <MyJobsView jobs={result} client={client} onOpen={onOpen} onPost={onPost} />;
  return (
    <Screen tab>
      <MainTitle action={<NotificationBell />}>{t.title}</MainTitle>
      {/* That state has a filled button of its own, and a screen has one (docs/design.md 1.3). */}
      {client && <Button quiet={refused} label={en.signIn.postJob} onPress={onPost} />}
      <RequestState error={error} loading={!error} label={t.loading} prerequisite={{ href: "/choose-role", label: en.screenState.chooseRole, message: en.screenState.clientRoleRequired }}
        retry={token ? () => { setResult(undefined); setAttempt((n) => n + 1); } : undefined} />
    </Screen>
  );
}

export function JobDetailPage() {
  const { token } = useSession();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  return <JobDetails key={`${id}:${token}`} id={id} token={token} onBack={() => router.dismissTo('/jobs')}
    onApplicants={() => router.push({ pathname: '/jobs/[id]/applicants', params: { id } })} />;
}

function JobDetails({ id, token, onBack, onApplicants }: {
  id: string; token: string | null | undefined; onBack(): void; onApplicants(): void;
}) {
  const [result, setResult] = useState<JobDetail | string | ApiError>();
  const focused = useIsFocused();
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const cancelKey = useRef<string | undefined>(undefined);
  const client: ClientOptions = { baseUrl: apiBaseUrl, getToken: () => token ?? null };

  useEffect(() => {
    if (!token || !focused) return;
    let active = true;
    getJob({ baseUrl: apiBaseUrl, getToken: () => token }, id).then(
      (job) => { if (active) setResult(job); },
      (error: unknown) => { if (active) setResult(error instanceof ApiError ? error : codeOf(error)); },
    );
    return () => { active = false; };
  }, [token, id, attempt, focused]);

  const reload = (problem?: string) => {
    setNotice(problem);
    setEditing(false);
    setResult(undefined);
    setAttempt((previous) => previous + 1);
  };

  const cancel = async () => {
    if (cancelling) return;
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

  const confirm = () => Alert.alert(t.confirmCancel, undefined, [
    { text: t.keep, style: 'cancel' },
    { text: t.cancel, style: 'destructive', onPress: () => void cancel() },
  ]);
  const job = typeof result === 'object' && !(result instanceof ApiError) ? result : undefined;
  const error = token === null ? 'unauthenticated' : typeof result === 'string' || result instanceof ApiError ? result : undefined;
  // The job may have changed elsewhere since it was read, and the next edit starts from the saved one.
  if (job && editing) return <PostJob client={client} onDone={() => reload()}
    editing={{ job, onSaved: () => reload(), onUnavailable: () => reload('job_not_open') }} />;
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: space[4], paddingBottom: space[6] }}>
        {notice && notice !== (error instanceof ApiError ? error.code : error) && (notice === 'job_not_open'
        ? <NotAllowedState message={errorText(notice)} href="/jobs" label={t.backToJobs} />
        : <ErrorText>{errorText(notice)}</ErrorText>)}
        {job ? <JobDetailView job={job} cancelling={cancelling} onEdit={() => setEditing(true)} onCancel={confirm} onApplicants={onApplicants} /> : (
          <>
            <Title>{t.detail}</Title>
            <RequestState error={error} loading={!error} label={t.loadingDetail}
            prerequisite={{ href: '/jobs', label: t.title }}
            retry={token && (error instanceof ApiError ? error.code : error) !== 'not_found' ? () => reload() : undefined} />
          </>
        )}
        <Button quiet label={t.backToJobs} onPress={onBack} />
      </ScrollView>
    </Screen>
  );
}
