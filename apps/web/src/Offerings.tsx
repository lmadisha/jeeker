'use client';

import {
  ApiError,
  listCategories,
  listMyOfferings,
  newIdempotencyKey,
  saveOffering,
  type ClientOptions,
} from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import {
  centsToRands,
  formatMoney,
  offeringInputFrom,
  toggleDay,
  WEEK_DAYS,
  type Category,
  type Offering,
  type OfferingDraft,
  type OfferingWithMedia,
} from '@jeeker/shared';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { LoadingState, RequestState } from './components/ScreenState';
import { NumberField } from './components/NumberField';
import PageLink from './components/PageLink';
import { apiBaseUrl } from './config';
import { getDeviceLocation } from './location';
import { OfferingMediaEditor } from './OfferingMedia';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.offerings;

const card = (selected = false): CSSProperties => ({
  ...text(type.bodyLg),
  textAlign: 'left',
  width: '100%',
  minHeight: size.touchMin,
  padding: `${space[3]}px ${space[4]}px`,
  borderRadius: radius.md,
  border: `1px solid ${selected ? c('action') : c('borderStrong')}`,
  backgroundColor: selected ? c('selected') : c('canvas'),
  color: selected ? c('onSelected') : c('text'),
  cursor: 'pointer',
});

const rateText = (offering: Offering) =>
  offering.rate_cents === null ? t.rateNotSet : formatMoney(offering.rate_cents, offering.currency);

function problemFor(error: unknown): { message: string; field?: string; error?: ApiError } {
  if (!(error instanceof ApiError) || error.code === 'network_error') return { message: t.offline };
  if (error.status === 422) {
    const field = String(error.details?.field ?? '');
    return { message: (t.invalidFields as Record<string, string>)[field] ?? t.invalid, field };
  }
  if (error.status === 403) return { message: t.notAllowed, error };
  if (error.status === 404) return { message: t.notFound };
  return { message: error.code === 'rate_limited' ? errorText(error.code) : error.message };
}

/** The editable fields of W-11, from a saved offering or empty for a new category. */
function draftOf(offering?: Offering): OfferingDraft & { lat?: number; lng?: number } {
  return offering
    ? {
        rate:
          offering.rate_cents === null
            ? ''
            : centsToRands(offering.rate_cents),
        ...offering.base_location,
        km: String(offering.max_distance_km),
        days: offering.availability.days ?? [],
        active: offering.is_active,
      }
    : { rate: '', km: '25', days: [], active: true };
}

/** W-11: rate, area served, days and the active switch. Create and edit use the same form and the same PUT. */
export function OfferingForm({
  client,
  categoryId,
  categoryName,
  categoryRequirements,
  existing,
  onSaved,
  onBack,
}: {
  client: ClientOptions;
  categoryId: string;
  categoryName: string;
  categoryRequirements?: string[];
  existing?: OfferingWithMedia;
  onSaved(): void;
  onBack(): void;
}) {
  const [draft, setDraft] = useState(() => draftOf(existing));
  const [locating, setLocating] = useState<'idle' | 'busy' | 'denied'>('idle');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{ message: string; field?: string; error?: ApiError }>();
  const key = useRef(newIdempotencyKey());

  const edit = (patch: Partial<typeof draft>) => {
    key.current = newIdempotencyKey(); // different details are a different request
    setProblem(undefined);
    setDraft((now) => ({ ...now, ...patch }));
  };
  const input = offeringInputFrom(draft);
  const fieldError = (field: string) => (problem?.field === field ? problem.message : undefined);

  const submit = async () => {
    if (!input || saving) return;
    setSaving(true);
    setProblem(undefined);
    try {
      await saveOffering(client, categoryId, input, key.current);
      onSaved();
    } catch (error) {
      setProblem(problemFor(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}
      >
        <Title>{t.editTitle}</Title>
        <Body>{categoryName}</Body>
        {!existing && !!categoryRequirements?.length && (
          <>
            <Body>{t.requires.replace('{names}', () => categoryRequirements.join(', '))}</Body>
            <Body>{t.requiresHint}</Body>
          </>
        )}
        <NumberField
          label={t.rate}
          prefix={en.formControls.randPrefix}
          decimals={2}
          value={draft.rate}
          onChange={(rate) => edit({ rate })}
          hint={t.rateHint}
          error={fieldError('rate_cents')}
        />
        <h2 style={{ ...text(type.title3), margin: 0 }}>{t.area}</h2>
        <Button
          quiet
          label={locating === 'busy' ? t.locating : t.useLocation}
          disabled={locating === 'busy'}
          onClick={() => {
            setLocating('busy');
            getDeviceLocation((location) => {
              if (!location) return setLocating('denied');
              edit(location);
              setLocating('idle');
            });
          }}
        />
        {draft.lat !== undefined && locating !== 'denied' && <Body>{t.locationSet}</Body>}
        {locating === 'denied' && <ErrorText>{t.locationDenied}</ErrorText>}
        {fieldError('base_location') && <ErrorText>{fieldError('base_location')}</ErrorText>}
        <NumberField
          label={t.distance}
          decimals={0}
          value={draft.km}
          onChange={(km) => edit({ km })}
          hint={t.distanceHint}
          error={fieldError('max_distance_km')}
        />
        <fieldset
          style={{
            border: 0,
            margin: 0,
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: space[2],
          }}
        >
          <legend style={{ ...text(type.label), padding: 0, marginBottom: space[2] }}>
            {t.days}
          </legend>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[2] }}>
            {WEEK_DAYS.map((day) => {
              const on = draft.days.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  className="jk-btn"
                  aria-pressed={on}
                  style={{
                    ...card(on),
                    width: 'auto',
                    minWidth: size.touchMin,
                    textAlign: 'center',
                    padding: `${space[2]}px ${space[3]}px`,
                  }}
                  onClick={() => edit({ days: toggleDay(draft.days, day) })}
                >
                  {t.dayNames[day]}
                </button>
              );
            })}
          </div>
          {fieldError('availability') && <ErrorText>{fieldError('availability')}</ErrorText>}
        </fieldset>
        <button
          type="button"
          role="switch"
          aria-checked={draft.active}
          className="jk-btn"
          style={card(draft.active)}
          onClick={() => edit({ active: !draft.active })}
        >
          {t.active}
          <span style={{ ...text(type.caption), display: 'block' }}>{t.activeHint}</span>
        </button>
        {existing && <OfferingMediaEditor client={client} categoryId={categoryId} initial={existing.media} />}
        {problem && !problem.field && (problem.error ? <RequestState error={problem.error} prerequisite={{ href: "/choose-role", label: en.screenState.chooseRole, message: en.screenState.workerRoleRequired }} /> : <ErrorText>{problem.message}</ErrorText>)}
        {saving && <LoadingState label={t.saving} rows={1} />}
        <Button action="write"
          submit
          disabled={!input || saving}
          label={saving ? t.saving : problem ? t.retry : t.save}
        />
        <Button quiet label={t.back} onClick={onBack} />
      </form>
    </Screen>
  );
}

export function OfferingList({
  offerings,
  onOpen,
  onAdd,
  onCertificates,
}: {
  offerings: Offering[];
  onOpen(categoryId: string): void;
  onAdd(): void;
  onCertificates?(): void;
}) {
  return (
    <Screen>
      <PageLink href="/profile" />
      <Title>{t.title}</Title>
      {offerings.length === 0 && <Body>{t.empty}</Body>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: space[2] }}>
        {offerings.map((offering) => (
          <li key={offering.id}>
            <button
              type="button"
              className="jk-btn"
              style={{ ...card(), display: 'grid', gap: space[1] }}
              onClick={() => onOpen(offering.category_id)}
            >
              <strong>{offering.category_name}</strong>
              <span style={{ color: c('textSecondary') }}>
                {rateText(offering)}
                {offering.is_active ? '' : ` · ${t.paused}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Button label={t.add} onClick={onAdd} />
      {onCertificates && <Button quiet label={en.certificates.title} onClick={onCertificates} />}
    </Screen>
  );
}

/** W-10: the active categories the worker does not hold yet. */
export function AddCategoryView({
  categories,
  onPick,
  onBack,
}: {
  categories: Category[];
  onPick(id: string): void;
  onBack(): void;
}) {
  return (
    <Screen>
      <Title>{t.addTitle}</Title>
      <Body>{t.addHint}</Body>
      {categories.length === 0 && <Body>{t.addEmpty}</Body>}
      {categories.map((category) => (
        <button
          key={category.id}
          type="button"
          className="jk-btn"
          style={card()}
          onClick={() => onPick(category.id)}
        >
          {category.name}
          {!!category.requirements?.length && (
            <span style={{ ...text(type.caption), display: 'block', color: c('textSecondary') }}>
              {t.requires.replace('{names}', () => category.requirements.join(', '))}
            </span>
          )}
          {category.needs_review && (
            <span style={{ ...text(type.caption), display: 'block', color: c('textSecondary') }}>
              {t.needsReview}
            </span>
          )}
        </button>
      ))}
      <Button quiet label={t.back} onClick={onBack} />
    </Screen>
  );
}

interface Data {
  offerings: OfferingWithMedia[];
  categories: Category[];
}

/** Loads saved offerings and looks up the live catalogue only when the screen needs it. */
function Loaded({
  title,
  catalogueFor,
  back,
  children,
}: {
  title: string;
  catalogueFor?: true | string;
  back: ReactNode;
  children(data: Data, client: ClientOptions): ReactNode;
}) {
  const { token } = useSession();
  const [result, setResult] = useState<Data | string | ApiError>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token) return;
    let active = true;
    const client = { baseUrl: apiBaseUrl, getToken: () => token };
    const offerings = listMyOfferings(client);
    const categories = catalogueFor === true ? listCategories(client) : offerings.then((saved) =>
      catalogueFor && !saved.some((offering) => offering.category_id === catalogueFor) ? listCategories(client) : []);
    Promise.all([offerings, categories]).then(
      ([offerings, categories]) => {
        if (active) setResult({ offerings, categories });
      },
      (error: unknown) => {
        if (active) setResult(error instanceof ApiError ? error : 'unknown');
      },
    );
    return () => {
      active = false;
    };
  }, [token, attempt, catalogueFor]);

  if (typeof result === 'object' && !(result instanceof ApiError) && token)
    return <>{children(result, { baseUrl: apiBaseUrl, getToken: () => token })}</>;
  const error =
    token === null ? 'unauthenticated' : typeof result === 'string' || result instanceof ApiError ? result : undefined;
  return (
    <Screen>
      {back}
      <Title>{title}</Title>
      <RequestState error={error} loading={!error} label={t.loading} prerequisite={{ href: "/choose-role", label: en.screenState.chooseRole, message: en.screenState.workerRoleRequired }}
        retry={token ? () => { setResult(undefined); setAttempt((n) => n + 1); } : undefined} />
    </Screen>
  );
}

export function MyOfferingsPage() {
  const router = useRouter();
  return (
    <Loaded title={t.title} back={<PageLink href="/profile" />}>
      {({ offerings }) => (
        <OfferingList
          offerings={offerings}
          onOpen={(id) => router.push(`/offerings/${id}`)}
          onAdd={() => router.push('/offerings/add')}
          onCertificates={() => router.push('/certificates')}
        />
      )}
    </Loaded>
  );
}

export function AddCategoryPage() {
  const router = useRouter();
  return (
    <Loaded title={t.addTitle} catalogueFor back={<PageLink href="/offerings">{t.back}</PageLink>}>
      {({ offerings, categories }) => (
        <AddCategoryView
          categories={categories.filter((x) => !offerings.some((o) => o.category_id === x.id))}
          onPick={(id) => router.push(`/offerings/${id}`)}
          onBack={() => router.push('/offerings')}
        />
      )}
    </Loaded>
  );
}

export function EditOfferingPage() {
  const router = useRouter();
  const { categoryId } = useParams<{ categoryId: string }>();
  return (
    <Loaded title={t.editTitle} catalogueFor={categoryId} back={<PageLink href="/offerings">{t.back}</PageLink>}>
      {({ offerings, categories }, client) => {
        const existing = offerings.find((o) => o.category_id === categoryId);
        const category = categories.find((x) => x.id === categoryId);
        const name = existing?.category_name ?? category?.name;
        if (!name) {
          return (
            <Screen>
              <Title>{t.editTitle}</Title>
              <ErrorText>{t.notFound}</ErrorText>
              <Button quiet label={t.back} onClick={() => router.push('/offerings')} />
            </Screen>
          );
        }
        return (
          <OfferingForm
            key={categoryId}
            client={client}
            categoryId={categoryId}
            categoryName={name}
            categoryRequirements={category?.requirements}
            existing={existing}
            onSaved={() => router.replace('/offerings')}
            onBack={() => router.push('/offerings')}
          />
        );
      }}
    </Loaded>
  );
}
