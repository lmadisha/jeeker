import { ApiError, listCategories, newIdempotencyKey, postJob, updateJob, type ClientOptions } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { addressInText, feeCents, formatMoney, jobEditChanges, jobLocalTime, JOB_CURRENCY, JOB_WORKERS_STEPPER_MAX, localDateValue, localToIso, MAX_JOB_AREA_LENGTH, randsToCents, type Category, type Job, type JobDetail, type JobInput } from '@jeeker/shared';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Back } from './components/Back';
import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { DateField } from './components/DateField';
import { NumberField } from './components/NumberField';
import { Stepper } from './components/Stepper';
import { TimeField } from './components/TimeField';
import { getDeviceLocation } from './location';
import { NotVerified } from './NotVerified';
import { Body, Button, ErrorText, Field, PageScroll, Screen, Title, useTheme } from './signin/ui';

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

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  const { colours } = useTheme();
  const style = { ...type.bodyLg, fontFamily: fontFamily.text, color: colours.text, fontWeight: strong ? ('600' as const) : ('400' as const) };
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space[4] }}>
      <Text style={{ ...style, color: strong ? colours.text : colours.textSecondary }}>{label}</Text>
      <Text style={{ ...style, flexShrink: 1 }}>{value}</Text>
    </View>
  );
}

export function JobAmounts({ cents }: { cents: number }) {
  return (
    <View accessibilityLiveRegion="polite" style={{ gap: space[2] }}>
      <Row label={t.workerGets} value={formatMoney(cents)} />
      <Row label={t.fee} value={formatMoney(feeCents(cents))} />
      <Row strong label={t.total} value={formatMoney(cents + feeCents(cents))} />
    </View>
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

/** C-02 on mobile: category, details, price, summary, then the posted state. Calls GET /v1/categories and POST /v1/jobs. */
export default function PostJob({ client, onDone, onMyJobs, editing }: {
  client: ClientOptions; onDone: () => void; onMyJobs?: () => void; editing?: EditOptions;
}) {
  const { colours } = useTheme();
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
  const [locating, setLocating] = useState<'idle' | 'busy' | 'denied' | 'unavailable'>('idle');
  const [posting, setPosting] = useState(false);
  const [problem, setProblem] = useState<{ message: string; field?: string; notVerified?: boolean; error?: ApiError }>();
  const [posted, setPosted] = useState<Job>();
  const key = useRef(newIdempotencyKey());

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
  const workers = /^\d+$/.test(draft.workers) && Number(draft.workers) >= 1 ? Number(draft.workers) : null;
  const valid = [
    !!draft.categoryId,
    !!(draft.title.trim() && draft.description.trim() && draft.address.trim() && draft.lat !== undefined && startsAt && (sameStart || Date.parse(startsAt) > Date.now())),
    cents !== null && workers !== null,
    true,
  ];

  const locate = async () => {
    setLocating('busy');
    const location = await getDeviceLocation();
    if (typeof location === 'string') return setLocating(location);
    edit(location);
    setLocating('idle');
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
      <Screen scroll>
        <Title>{review ? t.postedInReviewTitle : t.postedTitle}</Title>
        <Body>{review ? t.postedInReviewBody : t.postedBody}</Body>
        <Body secondary={false}>{`${posted.title}: ${review ? t.statusInReview : t.statusOpen}`}</Body>
        {onMyJobs && <Button label={en.myJobs.title} onPress={onMyJobs} />}
        <Button quiet={Boolean(onMyJobs)} label={t.done} onPress={onDone} />
      </Screen>
    );
  }

  const chosen = Array.isArray(categories) ? categories.find((x) => x.id === draft.categoryId) : undefined;
  const next = () => {
    if (step === finalStep) return void submit();
    const field = step === 1 ? addressInText(draft) : undefined;
    if (field) setProblem({ message: t.addressInText[field], field });
    else if (step === 2 && draft.limit && workers !== null && Number(draft.limit) < workers) {
      setProblem({ message: t.invalidFields.applicant_cap, field: 'applicant_cap' });
    } else setStep(step + 1);
  };
  return (
    <Screen>
      {/* A new page for each step: otherwise the next step opens as far down as the last one was. */}
      <PageScroll key={step} style={{ paddingBottom: space[6] }}>
        <Text style={{ ...type.label, fontFamily: fontFamily.text, color: colours.textSecondary }}>
          {t.stepOf.replace('{step}', String(step - firstStep + 1)).replace('{total}', String(finalStep - firstStep + 1))}
        </Text>

        {step === 0 && (
          <>
            <Title>{t.categoryTitle}</Title>
            <Body>{t.categoryHint}</Body>
            {categories === 'loading' && <LoadingState label={t.categoriesLoading} />}
            {!Array.isArray(categories) && categories !== 'loading' && (
              <>
                <ErrorText>{categories.failed}</ErrorText>
                <Button label={t.retry} onPress={() => setAttempt(attempt + 1)} />
              </>
            )}
            {Array.isArray(categories) && categories.length === 0 && <EmptyState message={t.categoriesEmpty} action={<Button quiet label={en.screenState.checkAgain} onPress={() => setAttempt(attempt + 1)} />} />}
            {Array.isArray(categories) &&
              categories.map((cat) => {
                const selected = cat.id === draft.categoryId;
                return (
                  <Pressable
                    key={cat.id}
                    accessibilityRole="radio"
                    accessibilityLabel={cat.needs_review ? `${cat.name}. ${t.needsReview}` : cat.name}
                    accessibilityState={{ checked: selected }}
                    onPress={() => edit({ categoryId: cat.id })}
                    style={{
                      minHeight: size.touchMin,
                      justifyContent: 'center',
                      paddingHorizontal: space[4],
                      paddingVertical: space[3],
                      borderRadius: radius.md,
                      borderWidth: 1,
                      borderColor: selected ? colours.action : colours.borderStrong,
                      backgroundColor: selected ? colours.selected : colours.canvas,
                    }}
                  >
                    <Text style={{ ...type.bodyLg, fontFamily: fontFamily.text, color: selected ? colours.onSelected : colours.text }}>{cat.name}</Text>
                    {cat.needs_review && (
                      <Text style={{ ...type.caption, fontFamily: fontFamily.text, color: colours.textSecondary }}>{t.needsReview}</Text>
                    )}
                  </Pressable>
                );
              })}
          </>
        )}

        {step === 1 && (
          <>
            <Title>{original ? en.myJobs.edit : t.detailsTitle}</Title>
            {original && <><Body>{en.myJobs.category}</Body><Body>{original.category_name}</Body></>}
            <Field label={t.jobTitle} value={draft.title} onChangeText={(title) => edit({ title })} error={problem?.field === 'title' ? ' ' : undefined} />
            <Body>{t.jobTitleHint}</Body>
            <Field
              label={t.description}
              multiline
              value={draft.description}
              onChangeText={(description) => edit({ description })}
              style={{ minHeight: 112, textAlignVertical: 'top', paddingTop: space[3] }}
              error={problem?.field === 'description' ? ' ' : undefined}
            />
            <DateField label={t.date} value={draft.date} min={localDateValue()} onChange={(date) => edit({ date })} />
            <TimeField label={t.time} value={draft.time} savedTime={originalTime} onChange={(time) => edit({ time })} error={problem?.field === 'starts_at' ? problem.message : undefined} />
            <Field label={t.area} hint={t.areaHint} value={draft.area} maxLength={MAX_JOB_AREA_LENGTH}
              onChangeText={(area) => edit({ area })} error={problem?.field === 'area' ? problem.message : undefined} />
            <Field label={t.address} hint={t.addressHint} autoComplete="street-address" value={draft.address} onChangeText={(address) => edit({ address })} error={problem?.field === 'address' ? ' ' : undefined} />
            <Button quiet label={locating === 'busy' ? t.locating : t.useLocation} disabled={locating === 'busy'} onPress={() => void locate()} />
            {draft.lat !== undefined && locating !== 'denied' && locating !== 'unavailable' && <Body>{t.locationSet}</Body>}
            {locating === 'denied' && <ErrorText>{t.locationDenied}</ErrorText>}
            {locating === 'unavailable' && <ErrorText>{en.screenState.locationUnavailable}</ErrorText>}
            {problem?.field === 'location' && <ErrorText>{problem.message}</ErrorText>}
          </>
        )}

        {step === 2 && (
          <>
            <Title>{t.priceTitle}</Title>
            <NumberField label={t.price} prefix={en.formControls.randPrefix} decimals={2} value={draft.price}
              onChange={(price) => edit({ price })} hint={t.priceHint} error={problem?.field === 'price_cents' ? problem.message : undefined} />
            <Stepper label={t.workersNeeded} min={1} max={JOB_WORKERS_STEPPER_MAX} value={Number(draft.workers)}
              onChange={(value) => edit({ workers: String(value) })} error={problem?.field === 'workers_needed' ? problem.message : undefined} />
            <NumberField label={t.applicantLimit} decimals={0} value={draft.limit} hint={t.applicantLimitHint}
              onChange={(value) => { if (value.length < 10) edit({ limit: value }); }}
              error={problem?.field === 'applicant_cap' ? problem.message : undefined} />
            {cents !== null && <JobAmounts cents={cents} />}
          </>
        )}

        {step === 3 && (
          <>
            <Title>{t.summaryTitle}</Title>
            <View style={{ gap: space[2] }}>
              <Row label={t.categoryTitle} value={chosen?.name ?? ''} />
              <Row label={t.jobTitle} value={draft.title} />
              <Row label={t.date} value={`${draft.date} ${draft.time}`} />
              {!!draft.area.trim() && <Row label={t.area} value={draft.area.trim()} />}
              <Row label={t.address} value={draft.address} />
              <Row label={t.workersNeeded} value={String(workers ?? '')} />
              {!!draft.limit && <Row label={t.applicantLimit} value={draft.limit} />}
            </View>
            {cents !== null && <JobAmounts cents={cents} />}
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
          disabled={!valid[step] || posting || (step === finalStep && !canSubmit)}
          onPress={next}
          label={step < finalStep ? t.next : posting ? (editing ? en.myJobs.saving : t.posting) : problem ? t.retry : editing ? en.myJobs.save : t.post}
        />
        {step > firstStep && <Button quiet label={t.back} onPress={() => { setProblem(undefined); setStep(step - 1); }} />}
        {step === firstStep && !editing && <Back />}
        {editing && <Button quiet label={en.myJobs.discard} onPress={onDone} />}
      </PageScroll>
    </Screen>
  );
}
