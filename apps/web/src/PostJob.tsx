'use client';

import {
  ApiError,
  listCategories,
  newIdempotencyKey,
  postJob,
  updateJob,
  type ClientOptions,
} from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { addressInText, feeCents, formatMoney, jobEditChanges, jobLocalTime, JOB_CURRENCY, JOB_WORKERS_STEPPER_MAX, localDateValue, localToIso, MAX_JOB_AREA_LENGTH, randsToCents, type Category, type Job, type JobDetail, type JobInput } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type CSSProperties } from 'react';

import PageLink from './components/PageLink';
import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { DateField } from './components/DateField';
import { NumberField } from './components/NumberField';
import { Stepper } from './components/Stepper';
import { TimeField } from './components/TimeField';
import { apiBaseUrl } from './config';
import { getDeviceLocation } from './location';
import { NotVerified } from './NotVerified';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Field, Screen, text, TextArea, Title } from './signin/ui';

const t = en.postJob;
const STEPS = 4;

interface EditOptions {
  job: JobDetail;
  onSaved(): void;
  onUnavailable(): void;
}

interface Draft {
  categoryId: string;
  title: string;
  description: string;
  date: string;
  time: string;
  address: string;
  area: string;
  lat?: number;
  lng?: number;
  price: string;
  workers: string;
  limit: string;
}

const emptyDraft: Draft = { categoryId: '', title: '', description: '', date: '', time: '', address: '', area: '', price: '', workers: '1', limit: '' };

/** The step each API field lives on, so a 422 sends the person back to it. */
const stepOfField: Record<string, number> = {
  category_id: 0, title: 1, description: 1, starts_at: 1, location: 1, address: 1, area: 1,
  price_cents: 2, currency: 2, workers_needed: 2, applicant_cap: 2,
};

const card = (selected: boolean): CSSProperties => ({
  ...text(type.bodyLg),
  textAlign: 'left',
  minHeight: size.touchMin,
  padding: `${space[3]}px ${space[4]}px`,
  borderRadius: radius.md,
  border: `1px solid ${selected ? c('action') : c('borderStrong')}`,
  backgroundColor: selected ? c('selected') : c('canvas'),
  color: selected ? c('onSelected') : c('text'),
  cursor: 'pointer',
});

function workersOf(draft: Draft) {
  const n = Number(draft.workers);
  return /^\d+$/.test(draft.workers) && n >= 1 ? n : null;
}

/** The price step: price, workers needed, and what the client pays. Fee and total come from feeCents, in whole cents. */
export function PriceStep({
  price,
  workers,
  limit,
  onPrice,
  onWorkers,
  onLimit,
  error,
}: {
  price: string;
  workers: string;
  limit: string;
  onPrice: (value: string) => void;
  onWorkers: (value: string) => void;
  onLimit: (value: string) => void;
  error?: string;
}) {
  const cents = randsToCents(price);
  return (
    <>
      <Title>{t.priceTitle}</Title>
      <NumberField label={t.price} prefix={en.formControls.randPrefix} decimals={2} value={price}
        onChange={onPrice} hint={t.priceHint} error={error === 'price_cents' ? t.invalidFields.price_cents : undefined} />
      <Stepper label={t.workersNeeded} min={1} max={JOB_WORKERS_STEPPER_MAX} value={Number(workers)}
        onChange={(value) => onWorkers(String(value))} error={error === 'workers_needed' ? t.invalidFields.workers_needed : undefined} />
      <NumberField label={t.applicantLimit} decimals={0} value={limit} hint={t.applicantLimitHint}
        onChange={(value) => { if (value.length < 10) onLimit(value); }}
        error={error === 'applicant_cap' ? t.invalidFields.applicant_cap : undefined} />
      {cents !== null && <JobAmounts cents={cents} />}
    </>
  );
}

export function JobAmounts({ cents }: { cents: number }) {
  return (
    <dl aria-live="polite" style={{ ...text(type.bodyLg), margin: 0, display: 'grid', gridTemplateColumns: '1fr auto', gap: space[2] }}>
      <dt>{t.workerGets}</dt>
      <dd style={{ margin: 0 }}>{formatMoney(cents)}</dd>
      <dt>{t.fee}</dt>
      <dd style={{ margin: 0 }}>{formatMoney(feeCents(cents))}</dd>
      <dt style={{ fontWeight: 600 }}>{t.total}</dt>
      <dd style={{ margin: 0, fontWeight: 600 }}>{formatMoney(cents + feeCents(cents))}</dd>
    </dl>
  );
}

function problemFor(error: unknown): { message: string; field?: string; notVerified?: boolean; error?: ApiError } {
  if (!(error instanceof ApiError) || error.code === 'network_error') return { message: t.offline };
  if (error.status === 422) {
    const field = String(error.details?.field ?? '');
    const messages = error.details?.reason === 'address_in_text' ? t.addressInText : t.invalidFields;
    return { message: (messages as Record<string, string>)[field] ?? t.invalid, field };
  }
  if (error.code === 'id_not_verified') return { message: en.notVerified.body, notVerified: true };
  if (error.status === 403) return { message: t.notAllowed, error };
  return { message: error.code === 'rate_limited' ? errorText(error.code) : error.message };
}

/** C-02 on web: category, details, price, summary, then the posted state. Calls GET /v1/categories and POST /v1/jobs. */
export function PostJobForm({ client, onDone, onMyJobs, editing }: {
  client: ClientOptions; onDone: () => void; onMyJobs?: () => void; editing?: EditOptions;
}) {
  const original = editing?.job;
  const firstStep = original ? 1 : 0;
  const finalStep = original ? 2 : STEPS - 1;
  const originalDate = original ? localDateValue(new Date(original.starts_at)) : '';
  const originalTime = original ? jobLocalTime(original.starts_at) : '';
  const [step, setStep] = useState(firstStep);
  const [draft, setDraft] = useState<Draft>(() => original ? {
    categoryId: original.category_id, title: original.title, description: original.description,
    date: originalDate, time: originalTime, address: original.address, area: original.area ?? '',
    ...original.location, price: formatMoney(original.price_cents).slice(1).replaceAll(',', ''), workers: String(original.workers_needed),
    limit: String(original.applicant_cap ?? ''),
  } : emptyDraft);
  const [categories, setCategories] = useState<Category[] | 'loading' | { failed: string }>('loading');
  const [attempt, setAttempt] = useState(0);
  const [locating, setLocating] = useState<'idle' | 'busy' | 'denied'>('idle');
  const [posting, setPosting] = useState(false);
  const [problem, setProblem] = useState<{ message: string; field?: string; notVerified?: boolean; error?: ApiError }>();
  const [posted, setPosted] = useState<Job>();
  const key = useRef(newIdempotencyKey());
  const form = useRef<HTMLFormElement>(null);
  const previousStep = useRef(step);

  useEffect(() => {
    if (previousStep.current === step) return;
    previousStep.current = step;
    const heading = form.current?.querySelector('h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }, [step]);

  useEffect(() => {
    if (original) return;
    setCategories('loading');
    listCategories(client).then(setCategories, (e: unknown) =>
      setCategories({ failed: e instanceof ApiError && e.code !== 'network_error' ? t.loadFailed : t.offline }),
    );
    // The client options are rebuilt every render; reload only on a retry.
  }, [attempt, original]);

  const edit = (patch: Partial<Draft>) => {
    key.current = newIdempotencyKey(); // different details are a different request
    setProblem(undefined);
    setDraft((now) => ({ ...now, ...patch }));
  };

  const sameStart = original && originalDate === draft.date && originalTime === draft.time;
  const startsAt = sameStart ? original.starts_at : localToIso(draft.date, draft.time);
  const cents = randsToCents(draft.price);
  const workers = workersOf(draft);
  const valid = [
    !!draft.categoryId,
    !!(draft.title.trim() && draft.description.trim() && draft.address.trim() && draft.lat !== undefined && startsAt && (sameStart || Date.parse(startsAt) > Date.now())),
    cents !== null && workers !== null,
    true,
  ];

  const locate = () => {
    setLocating('busy');
    getDeviceLocation((location) => {
      if (!location) return setLocating('denied');
      edit(location);
      setLocating('idle');
    });
  };

  const input: JobInput | null = startsAt && cents !== null && workers !== null && draft.lat !== undefined && draft.lng !== undefined ? {
    category_id: draft.categoryId,
    title: draft.title.trim(),
    description: draft.description.trim(),
    starts_at: startsAt,
    location: { lat: draft.lat, lng: draft.lng },
    address: draft.address.trim(),
    area: draft.area.trim(),
    price_cents: cents,
    currency: JOB_CURRENCY,
    workers_needed: workers,
    applicant_cap: draft.limit ? Number(draft.limit) : null,
  } : null;
  const changes = original && input ? jobEditChanges(original, input) : undefined;
  const canSubmit = !editing || Boolean(changes && Object.keys(changes).length);

  const submit = async () => {
    if (!input || !canSubmit || posting) return;
    setPosting(true);
    setProblem(undefined);
    try {
      if (editing && changes) {
        await updateJob(client, editing.job.id, changes, key.current);
        editing.onSaved();
      } else {
        setPosted(await postJob(client, input, key.current));
      }
    } catch (error) {
      if (editing && error instanceof ApiError && error.code === 'job_not_open') {
        editing.onUnavailable();
        return;
      }
      const found = problemFor(error);
      setProblem(found);
      if (found.field !== undefined && found.field in stepOfField) setStep(stepOfField[found.field] ?? 3);
    } finally {
      setPosting(false);
    }
  };

  if (posted) {
    const review = posted.status === 'in_review';
    return (
      <Screen>
        <Title>{review ? t.postedInReviewTitle : t.postedTitle}</Title>
        <Body>{review ? t.postedInReviewBody : t.postedBody}</Body>
        <p style={{ ...text(type.label), margin: 0 }}>
          {posted.title}: {review ? t.statusInReview : t.statusOpen}
        </p>
        {onMyJobs && <Button label={en.myJobs.title} onClick={onMyJobs} />}
        <Button quiet={Boolean(onMyJobs)} label={t.done} onClick={onDone} />
      </Screen>
    );
  }

  const chosen = Array.isArray(categories) ? categories.find((x) => x.id === draft.categoryId) : undefined;
  return (
    <Screen>
      {!original && step === firstStep && <PageLink href="/jobs" />}
      <form
        ref={form}
        onSubmit={(e) => {
          e.preventDefault();
          if (step === finalStep) {
            if (!posting) void submit();
          } else if (valid[step]) {
            const field = step === 1 ? addressInText(draft) : undefined;
            if (field) setProblem({ message: t.addressInText[field], field });
            else if (step === 2 && draft.limit && workers !== null && Number(draft.limit) < workers) {
              setProblem({ message: t.invalidFields.applicant_cap, field: 'applicant_cap' });
            } else setStep(step + 1);
          }
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}
      >
        <p style={{ ...text(type.label), margin: 0, color: c('textSecondary') }}>
          {t.stepOf.replace('{step}', String(step - firstStep + 1)).replace('{total}', String(finalStep - firstStep + 1))}
        </p>

        {step === 0 && (
          <>
            <Title>{t.categoryTitle}</Title>
            <Body>{t.categoryHint}</Body>
            {categories === 'loading' && <LoadingState label={t.categoriesLoading} />}
            {!Array.isArray(categories) && categories !== 'loading' && (
              <>
                <ErrorText>{categories.failed}</ErrorText>
                <Button label={t.retry} onClick={() => setAttempt(attempt + 1)} />
              </>
            )}
            {Array.isArray(categories) && categories.length === 0 && <EmptyState message={t.categoriesEmpty} action={<Button quiet label={en.screenState.checkAgain} onClick={() => setAttempt(attempt + 1)} />} />}
            {Array.isArray(categories) && (
              <div role="radiogroup" aria-label={t.categoryTitle} style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    role="radio"
                    aria-checked={cat.id === draft.categoryId}
                    className="jk-btn"
                    style={card(cat.id === draft.categoryId)}
                    onClick={() => edit({ categoryId: cat.id })}
                  >
                    {cat.name}
                    {cat.needs_review && <span style={{ ...text(type.caption), display: 'block', color: c('textSecondary') }}>{t.needsReview}</span>}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {step === 1 && (
          <>
            <Title>{original ? en.myJobs.edit : t.detailsTitle}</Title>
            {original && <><Body>{en.myJobs.category}</Body><Body>{original.category_name}</Body></>}
            <Field label={t.jobTitle} value={draft.title} onChange={(e) => edit({ title: e.target.value })} error={problem?.field === 'title'} />
            <Body>{t.jobTitleHint}</Body>
            <TextArea label={t.description} value={draft.description} onChange={(e) => edit({ description: e.target.value })} error={problem?.field === 'description'} />
            <DateField label={t.date} value={draft.date} min={localDateValue()} onChange={(date) => edit({ date })} />
            <TimeField label={t.time} value={draft.time} savedTime={originalTime} onChange={(time) => edit({ time })} error={problem?.field === 'starts_at' ? problem.message : undefined} />
            <Field label={t.area} hint={t.areaHint} value={draft.area} maxLength={MAX_JOB_AREA_LENGTH}
              onChange={(event) => edit({ area: event.target.value })} error={problem?.field === 'area'} />
            <Field label={t.address} hint={t.addressHint} autoComplete="street-address" value={draft.address} onChange={(e) => edit({ address: e.target.value })} error={problem?.field === 'address'} />
            <Button quiet label={locating === 'busy' ? t.locating : t.useLocation} disabled={locating === 'busy'} onClick={locate} />
            {draft.lat !== undefined && locating !== 'denied' && <Body>{t.locationSet}</Body>}
            {locating === 'denied' && <ErrorText>{t.locationDenied}</ErrorText>}
            {problem?.field === 'location' && <ErrorText>{problem.message}</ErrorText>}
          </>
        )}

        {step === 2 && (
          <PriceStep
            price={draft.price}
            workers={draft.workers}
            limit={draft.limit}
            onPrice={(price) => edit({ price })}
            onWorkers={(workers) => edit({ workers })}
            onLimit={(limit) => edit({ limit })}
            error={problem?.field}
          />
        )}

        {step === 3 && (
          <>
            <Title>{t.summaryTitle}</Title>
            <dl style={{ ...text(type.bodyLg), margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: `${space[2]}px ${space[4]}px` }}>
              <dt style={{ color: c('textSecondary') }}>{t.categoryTitle}</dt>
              <dd style={{ margin: 0 }}>{chosen?.name}</dd>
              <dt style={{ color: c('textSecondary') }}>{t.jobTitle}</dt>
              <dd style={{ margin: 0 }}>{draft.title}</dd>
              <dt style={{ color: c('textSecondary') }}>{t.date}</dt>
              <dd style={{ margin: 0 }}>{draft.date} {draft.time}</dd>
              {draft.area.trim() && <>
                <dt style={{ color: c('textSecondary') }}>{t.area}</dt>
                <dd style={{ margin: 0 }}>{draft.area.trim()}</dd>
              </>}
              <dt style={{ color: c('textSecondary') }}>{t.address}</dt>
              <dd style={{ margin: 0 }}>{draft.address}</dd>
              <dt style={{ color: c('textSecondary') }}>{t.workersNeeded}</dt>
              <dd style={{ margin: 0 }}>{workers}</dd>
              {draft.limit && <>
                <dt style={{ color: c('textSecondary') }}>{t.applicantLimit}</dt>
                <dd style={{ margin: 0 }}>{draft.limit}</dd>
              </>}
              <dt style={{ color: c('textSecondary') }}>{t.workerGets}</dt>
              <dd style={{ margin: 0 }}>{cents !== null && formatMoney(cents)}</dd>
              <dt style={{ color: c('textSecondary') }}>{t.fee}</dt>
              <dd style={{ margin: 0 }}>{cents !== null && formatMoney(feeCents(cents))}</dd>
              <dt style={{ fontWeight: 600 }}>{t.total}</dt>
              <dd style={{ margin: 0, fontWeight: 600 }}>{cents !== null && formatMoney(cents + feeCents(cents))}</dd>
            </dl>
            {chosen?.needs_review && <Body>{t.postedInReviewBody}</Body>}
          </>
        )}

        {problem?.notVerified && <NotVerified />}
        {problem?.error && <RequestState error={problem.error}
          prerequisite={editing ? { href: '/jobs', label: en.myJobs.title } : { href: '/choose-role', label: en.screenState.chooseRole }} />}
        {posting && <LoadingState label={editing ? en.myJobs.saving : t.posting} rows={1} />}
        {problem && !problem.error && !problem.notVerified && (!problem.field || !['starts_at', 'price_cents', 'workers_needed', 'applicant_cap', 'location'].includes(problem.field)) && (
          <ErrorText>{problem.message}</ErrorText>
        )}
        <Button action={step === finalStep ? "write" : undefined}
          submit
          disabled={!valid[step] || posting || (step === finalStep && !canSubmit)}
          label={step < finalStep ? t.next : posting ? (editing ? en.myJobs.saving : t.posting) : problem ? t.retry : editing ? en.myJobs.save : t.post}
        />
        {step > firstStep && <Button quiet label={t.back} onClick={() => { setProblem(undefined); setStep(step - 1); }} />}
        {editing && <Button quiet label={en.myJobs.discard} onClick={onDone} />}
      </form>
    </Screen>
  );
}

export default function PostJob() {
  const router = useRouter();
  const { token } = useSession();
  // The form loads categories on mount, so wait until the stored token has been read.
  if (token === undefined) return null;
  return <PostJobForm client={{ baseUrl: apiBaseUrl, getToken: () => token ?? null }} onDone={() => router.replace('/')} onMyJobs={() => router.replace('/jobs')} />;
}
