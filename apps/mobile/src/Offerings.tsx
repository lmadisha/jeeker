import {
  ApiError,
  listCategories,
  listMyOfferings,
  newIdempotencyKey,
  saveOffering,
  type ClientOptions,
} from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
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
import { useIsFocused, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { Back, useBack } from './components/Back';
import { LoadingState, RequestState } from './components/ScreenState';
import { NumberField } from './components/NumberField';
import { apiBaseUrl } from './config';
import { getDeviceLocation } from './location';
import { OfferingMediaEditor } from './OfferingMedia';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, ThemedSwitch, Title, useTheme } from './signin/ui';

const t = en.offerings;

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

function draftOf(offering?: Offering): OfferingDraft {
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

function Choice({
  label,
  selected,
  onPress,
  role = 'button',
  children,
}: {
  label: string;
  selected?: boolean;
  onPress(): void;
  role?: 'button' | 'checkbox';
  children: ReactNode;
}) {
  const { colours } = useTheme();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ selected, checked: role === 'checkbox' ? selected : undefined }}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: size.touchMin,
        justifyContent: 'center',
        paddingHorizontal: space[4],
        paddingVertical: space[3],
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: selected ? colours.action : colours.borderStrong,
        backgroundColor: selected ? colours.selected : pressed ? colours.surface : colours.canvas,
      })}
    >
      {children}
    </Pressable>
  );
}

function Line({
  children,
  strong,
  secondary,
}: {
  children: string;
  strong?: boolean;
  secondary?: boolean;
}) {
  const { colours } = useTheme();
  return (
    <Text
      style={{
        ...(strong ? type.label : type.bodyLg),
        fontFamily: fontFamily.text,
        color: secondary ? colours.textSecondary : colours.text,
      }}
    >
      {children}
    </Text>
  );
}

/** W-11: rate, area served, days and the active switch. Create and edit use the same form and the same PUT. */
export function OfferingForm({
  client,
  categoryId,
  categoryName,
  categoryRequirements,
  existing,
  onSaved,
}: {
  client: ClientOptions;
  categoryId: string;
  categoryName: string;
  categoryRequirements?: string[];
  existing?: OfferingWithMedia;
  onSaved(): void;
}) {
  const { colours } = useTheme();
  const [draft, setDraft] = useState(() => draftOf(existing));
  const [locating, setLocating] = useState<'idle' | 'busy' | 'denied' | 'unavailable'>('idle');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{ message: string; field?: string; error?: ApiError }>();
  const key = useRef(newIdempotencyKey());

  const edit = (patch: Partial<OfferingDraft>) => {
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

  const locate = async () => {
    setLocating('busy');
    const location = await getDeviceLocation();
    if (typeof location === 'string') return setLocating(location);
    edit(location);
    setLocating('idle');
  };

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ gap: space[4], paddingBottom: space[6] }}
        keyboardShouldPersistTaps="handled"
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
        <Text
          accessibilityRole="header"
          style={{ ...type.title3, fontFamily: fontFamily.display, color: colours.text }}
        >
          {t.area}
        </Text>
        <Button
          quiet
          label={locating === 'busy' ? t.locating : t.useLocation}
          disabled={locating === 'busy'}
          onPress={() => void locate()}
        />
        {draft.lat !== undefined && locating !== 'denied' && locating !== 'unavailable' && <Body>{t.locationSet}</Body>}
        {locating === 'denied' && <ErrorText>{t.locationDenied}</ErrorText>}
        {locating === 'unavailable' && <ErrorText>{en.screenState.locationUnavailable}</ErrorText>}
        {fieldError('base_location') && <ErrorText>{fieldError('base_location')}</ErrorText>}
        <NumberField
          label={t.distance}
          decimals={0}
          value={draft.km}
          onChange={(km) => edit({ km })}
          hint={t.distanceHint}
          error={fieldError('max_distance_km')}
        />
        <Line strong>{t.days}</Line>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {WEEK_DAYS.map((day) => (
            <Choice
              key={day}
              label={t.dayNames[day]}
              role="checkbox"
              selected={draft.days.includes(day)}
              onPress={() => edit({ days: toggleDay(draft.days, day) })}
            >
              <Line>{t.dayNames[day]}</Line>
            </Choice>
          ))}
        </View>
        {fieldError('availability') && <ErrorText>{fieldError('availability')}</ErrorText>}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space[4],
            minHeight: size.touchMin,
          }}
        >
          <View style={{ flex: 1 }}>
            <Line>{t.active}</Line>
            <Line secondary>{t.activeHint}</Line>
          </View>
          <ThemedSwitch
            accessibilityLabel={t.active}
            value={draft.active}
            onValueChange={(active) => edit({ active })}
          />
        </View>
        {existing && <OfferingMediaEditor client={client} categoryId={categoryId} initial={existing.media} />}
        {problem && !problem.field && (problem.error ? <RequestState error={problem.error} prerequisite={{ href: "/choose-role", label: en.screenState.chooseRole, message: en.screenState.workerRoleRequired }} /> : <ErrorText>{problem.message}</ErrorText>)}
        {saving && <LoadingState label={t.saving} rows={1} />}
        <Button action="write"
          disabled={!input || saving}
          onPress={() => void submit()}
          label={saving ? t.saving : problem ? t.retry : t.save}
        />
        <Back />
      </ScrollView>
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
      <ScrollView contentContainerStyle={{ gap: space[3], paddingBottom: space[6] }}>
        <Title>{t.title}</Title>
        {offerings.length === 0 && <Body>{t.empty}</Body>}
        {offerings.map((offering) => (
          <Choice key={offering.id} label={`${offering.category_name}. ${rateText(offering)}${offering.is_active ? '' : `. ${t.paused}`}`} onPress={() => onOpen(offering.category_id)}>
            <Line strong>{offering.category_name}</Line>
            <Line
              secondary
            >{`${rateText(offering)}${offering.is_active ? '' : ` · ${t.paused}`}`}</Line>
          </Choice>
        ))}
        <Button label={t.add} onPress={onAdd} />
        {onCertificates && <Button quiet label={en.certificates.title} onPress={onCertificates} />}
        <Back />
      </ScrollView>
    </Screen>
  );
}

/** W-10: the active categories the worker does not hold yet. */
export function AddCategoryView({
  categories,
  onPick,
}: {
  categories: Category[];
  onPick(id: string): void;
}) {
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: space[3], paddingBottom: space[6] }}>
        <Title>{t.addTitle}</Title>
        <Body>{t.addHint}</Body>
        {categories.length === 0 && <Body>{t.addEmpty}</Body>}
        {categories.map((category) => {
          const requires = category.requirements?.length
            ? t.requires.replace('{names}', () => category.requirements.join(', ')) : '';
          const label = [category.name, requires, category.needs_review && t.needsReview].filter(Boolean).join('. ');
          return (
            <Choice key={category.id} label={label} onPress={() => onPick(category.id)}>
              <Line>{category.name}</Line>
              {!!requires && <Line secondary>{requires}</Line>}
              {category.needs_review && <Line secondary>{t.needsReview}</Line>}
            </Choice>
          );
        })}
        <Back />
      </ScrollView>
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
  children,
}: {
  title: string;
  catalogueFor?: true | string;
  children(data: Data, client: ClientOptions): ReactNode;
}) {
  const { token } = useSession();
  const [result, setResult] = useState<Data | string | ApiError>();
  const [attempt, setAttempt] = useState(0);
  const focused = useIsFocused();
  useEffect(() => {
    if (!token || !focused) return;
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
  }, [token, attempt, focused, catalogueFor]);

  if (typeof result === 'object' && !(result instanceof ApiError) && token)
    return <>{children(result, { baseUrl: apiBaseUrl, getToken: () => token })}</>;
  const error =
    token === null ? 'unauthenticated' : typeof result === 'string' || result instanceof ApiError ? result : undefined;
  return (
    <Screen>
      <Title>{title}</Title>
      <RequestState error={error} loading={!error} label={t.loading} prerequisite={{ href: "/choose-role", label: en.screenState.chooseRole, message: en.screenState.workerRoleRequired }}
        retry={token ? () => { setResult(undefined); setAttempt((n) => n + 1); } : undefined} />
      <Back />
    </Screen>
  );
}

export function MyOfferingsPage() {
  const router = useRouter();
  return (
    <Loaded title={t.title}>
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
    <Loaded title={t.addTitle} catalogueFor>
      {({ offerings, categories }) => (
        <AddCategoryView
          categories={categories.filter((x) => !offerings.some((o) => o.category_id === x.id))}
          onPick={(id) => router.push(`/offerings/${id}`)}
        />
      )}
    </Loaded>
  );
}

export function EditOfferingPage() {
  const router = useRouter();
  const navigation = useNavigation();
  const back = useBack();
  const { categoryId } = useLocalSearchParams<{ categoryId: string }>();
  // `dismissTo` would replace only this page when My categories is not below it.
  const saved = () => navigation.getState()?.routes.some((route) => route.name === 'offerings/index')
    ? router.dismissTo('/offerings') : back();
  return (
    <Loaded title={t.editTitle} catalogueFor={categoryId}>
      {({ offerings, categories }, client) => {
        const existing = offerings.find((o) => o.category_id === categoryId);
        const category = categories.find((x) => x.id === categoryId);
        const name = existing?.category_name ?? category?.name;
        if (!name) {
          return (
            <Screen>
              <Title>{t.editTitle}</Title>
              <ErrorText>{t.notFound}</ErrorText>
              <Back />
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
            onSaved={saved}
          />
        );
      }}
    </Loaded>
  );
}
