import { ApiError, listCategories, newIdempotencyKey, postJob, type ClientOptions } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { feeCents, formatMoney, JOB_CURRENCY, JOB_WORKERS_STEPPER_MAX, localDateValue, localToIso, randsToCents, type Category, type Job } from '@jeeker/shared';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { DateField } from './components/DateField';
import { NumberField } from './components/NumberField';
import { Stepper } from './components/Stepper';
import { TimeField } from './components/TimeField';
import { Body, Button, ErrorText, Field, Screen, Title, useTheme } from './signin/ui';

const t = en.postJob;
const STEPS = 4;

interface Draft {
  categoryId: string;
  title: string;
  description: string;
  date: string;
  time: string;
  address: string;
  lat?: number;
  lng?: number;
  price: string;
  workers: string;
}

const emptyDraft: Draft = { categoryId: '', title: '', description: '', date: '', time: '', address: '', price: '', workers: '1' };

/** The step each API field lives on, so a 422 sends the person back to it. */
const stepOfField: Record<string, number> = {
  category_id: 0, title: 1, description: 1, starts_at: 1, location: 1, address: 1,
  price_cents: 2, currency: 2, workers_needed: 2,
};

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  const { colours } = useTheme();
  const style = { ...type.bodyLg, fontFamily: fontFamily.text, color: colours.text, fontWeight: strong ? ('600' as const) : ('400' as const) };
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[4] }}>
      <Text style={{ ...style, color: strong ? colours.text : colours.textSecondary }}>{label}</Text>
      <Text style={style}>{value}</Text>
    </View>
  );
}

function Amounts({ cents }: { cents: number }) {
  return (
    <View accessibilityLiveRegion="polite" style={{ gap: space[2] }}>
      <Row label={t.workerGets} value={formatMoney(cents)} />
      <Row label={t.fee} value={formatMoney(feeCents(cents))} />
      <Row strong label={t.total} value={formatMoney(cents + feeCents(cents))} />
    </View>
  );
}

function problemFor(error: unknown): { message: string; field?: string } {
  if (!(error instanceof ApiError) || error.code === 'network_error') return { message: t.offline };
  if (error.status === 422) {
    const field = String(error.details?.field ?? '');
    return { message: (t.invalidFields as Record<string, string>)[field] ?? t.invalid, field };
  }
  if (error.status === 403) return { message: t.notAllowed };
  return { message: t.failed };
}

/** C-02 on mobile: category, details, price, summary, then the posted state. Calls GET /v1/categories and POST /v1/jobs. */
export default function PostJob({ client, onDone }: { client: ClientOptions; onDone: () => void }) {
  const { colours } = useTheme();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [categories, setCategories] = useState<Category[] | 'loading' | { failed: string }>('loading');
  const [attempt, setAttempt] = useState(0);
  const [locating, setLocating] = useState<'idle' | 'busy' | 'denied'>('idle');
  const [posting, setPosting] = useState(false);
  const [problem, setProblem] = useState<{ message: string; field?: string }>();
  const [posted, setPosted] = useState<Job>();
  const key = useRef(newIdempotencyKey());

  useEffect(() => {
    setCategories('loading');
    listCategories(client).then(setCategories, (e: unknown) =>
      setCategories({ failed: e instanceof ApiError && e.code !== 'network_error' ? t.loadFailed : t.offline }),
    );
    // The client options are rebuilt every render; reload only on a retry.
  }, [attempt]);

  const edit = (patch: Partial<Draft>) => {
    key.current = newIdempotencyKey(); // different details are a different request
    setProblem(undefined);
    setDraft((now) => ({ ...now, ...patch }));
  };

  const startsAt = localToIso(draft.date, draft.time);
  const cents = randsToCents(draft.price);
  const workers = /^\d+$/.test(draft.workers) && Number(draft.workers) >= 1 ? Number(draft.workers) : null;
  const valid = [
    !!draft.categoryId,
    !!(draft.title.trim() && draft.description.trim() && draft.address.trim() && draft.lat !== undefined && startsAt && Date.parse(startsAt) > Date.now()),
    cents !== null && workers !== null,
    true,
  ];

  const locate = async () => {
    setLocating('busy');
    try {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) return setLocating('denied');
      const { coords } = await Location.getCurrentPositionAsync({});
      edit({ lat: coords.latitude, lng: coords.longitude });
      setLocating('idle');
    } catch {
      setLocating('denied');
    }
  };

  const submit = async () => {
    if (!startsAt || cents === null || workers === null || draft.lat === undefined || draft.lng === undefined) return;
    setPosting(true);
    setProblem(undefined);
    try {
      setPosted(
        await postJob(
          client,
          {
            category_id: draft.categoryId,
            title: draft.title.trim(),
            description: draft.description.trim(),
            starts_at: startsAt,
            location: { lat: draft.lat, lng: draft.lng },
            address: draft.address.trim(),
            price_cents: cents,
            currency: JOB_CURRENCY,
            workers_needed: workers,
          },
          key.current,
        ),
      );
    } catch (error) {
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
        <Body secondary={false}>{`${posted.title}: ${review ? t.statusInReview : t.statusOpen}`}</Body>
        <Button label={t.done} onPress={onDone} />
      </Screen>
    );
  }

  const chosen = Array.isArray(categories) ? categories.find((x) => x.id === draft.categoryId) : undefined;
  const next = () => (step === STEPS - 1 ? void submit() : setStep(step + 1));
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: space[4], paddingBottom: space[6] }} keyboardShouldPersistTaps="handled">
        <Text style={{ ...type.label, fontFamily: fontFamily.text, color: colours.textSecondary }}>
          {t.stepOf.replace('{step}', String(step + 1)).replace('{total}', String(STEPS))}
        </Text>

        {step === 0 && (
          <>
            <Title>{t.categoryTitle}</Title>
            <Body>{t.categoryHint}</Body>
            {categories === 'loading' && (
              <View accessibilityLabel={t.categoriesLoading} style={{ gap: space[3] }}>
                {[0, 1, 2].map((i) => (
                  <View key={i} style={{ height: size.touchMin, borderRadius: radius.md, backgroundColor: colours.surface }} />
                ))}
              </View>
            )}
            {!Array.isArray(categories) && categories !== 'loading' && (
              <>
                <ErrorText>{categories.failed}</ErrorText>
                <Button label={t.retry} onPress={() => setAttempt(attempt + 1)} />
              </>
            )}
            {Array.isArray(categories) && categories.length === 0 && <Body>{t.categoriesEmpty}</Body>}
            {Array.isArray(categories) &&
              categories.map((cat) => {
                const selected = cat.id === draft.categoryId;
                return (
                  <Pressable
                    key={cat.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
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
            <Title>{t.detailsTitle}</Title>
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
            <TimeField label={t.time} value={draft.time} onChange={(time) => edit({ time })} error={problem?.field === 'starts_at' ? problem.message : undefined} />
            <Field label={t.address} autoComplete="street-address" value={draft.address} onChangeText={(address) => edit({ address })} error={problem?.field === 'address' ? ' ' : undefined} />
            <Button quiet label={locating === 'busy' ? t.locating : t.useLocation} disabled={locating === 'busy'} onPress={() => void locate()} />
            {draft.lat !== undefined && locating !== 'denied' && <Body>{t.locationSet}</Body>}
            {locating === 'denied' && <ErrorText>{t.locationDenied}</ErrorText>}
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
            {cents !== null && <Amounts cents={cents} />}
          </>
        )}

        {step === 3 && (
          <>
            <Title>{t.summaryTitle}</Title>
            <View style={{ gap: space[2] }}>
              <Row label={t.categoryTitle} value={chosen?.name ?? ''} />
              <Row label={t.jobTitle} value={draft.title} />
              <Row label={t.date} value={`${draft.date} ${draft.time}`} />
              <Row label={t.address} value={draft.address} />
              <Row label={t.workersNeeded} value={String(workers ?? '')} />
            </View>
            {cents !== null && <Amounts cents={cents} />}
            {chosen?.needs_review && <Body>{t.postedInReviewBody}</Body>}
          </>
        )}

        {problem && (!problem.field || !['starts_at', 'price_cents', 'workers_needed', 'location'].includes(problem.field)) && (
          <ErrorText>{problem.message}</ErrorText>
        )}
        <Button
          disabled={!valid[step] || posting}
          onPress={next}
          label={step < STEPS - 1 ? t.next : posting ? t.posting : problem ? t.retry : t.post}
        />
        {step > 0 && <Button quiet label={t.back} onPress={() => setStep(step - 1)} />}
      </ScrollView>
    </Screen>
  );
}
