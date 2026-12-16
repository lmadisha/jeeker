import { ApiError, blocksOfflineAction, getJobApplicants, rejectApplication, setShortlisted } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { applicantReasonText, en, errorText } from '@jeeker/i18n';
import { createUndoWindow, formatMoney, type JobApplicant } from '@jeeker/shared';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, AppState, FlatList, Image, PanResponder, Platform, Pressable, Text, View } from 'react-native';

import { LoadingState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useOffline } from './connectivity';
import { useSession } from './session';
import { NotVerified } from './NotVerified';
import { Body, Button, ErrorText, Screen, Title, useTheme } from './signin/ui';

const t = en.applicants;
const s = en.shortlist;
const layoutKey = 'jeeker-applicants-layout';
type Layout = 'cards' | 'list';
type PendingReject = { value: JobApplicant; seconds: number } | null;

function DraggableCard({ children, disabled, onReject, onShortlist }: {
  children: ReactNode;
  disabled: boolean;
  onReject: () => void;
  onShortlist: () => void;
}) {
  const [offset] = useState(() => new Animated.Value(0));
  const actions = useRef({ disabled, onReject, onShortlist });
  useLayoutEffect(() => {
    actions.current = { disabled, onReject, onShortlist };
  }, [disabled, onReject, onShortlist]);

  const [responder] = useState(() => {
    function reset() {
      Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start();
    }
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) =>
        !actions.current.disabled && Math.abs(dx) > space[2] && Math.abs(dx) > Math.abs(dy),
      onPanResponderGrant: () => offset.stopAnimation(),
      onPanResponderMove: (_, { dx }) => offset.setValue(dx),
      onPanResponderRelease: (_, { dx }) => {
        reset();
        const action = actions.current;
        if (action.disabled) return;
        if (dx >= size.touchMin) action.onShortlist();
        if (dx <= -size.touchMin) action.onReject();
      },
      onPanResponderTerminate: reset,
    });
  });

  return (
    <Animated.View {...responder.panHandlers} style={{ transform: [{ translateX: offset }] }}>
      {children}
    </Animated.View>
  );
}

export function ApplicantAvatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  const { colours } = useTheme();
  const [failed, setFailed] = useState(false);
  const circle = { width: size.controlMd, height: size.controlMd, borderRadius: radius.full };
  if (photoUrl && !failed) {
    return (
      <Image
        source={{ uri: photoUrl }}
        accessibilityLabel={t.photoLabel.replace('{name}', name)}
        accessible
        accessibilityRole="image"
        onError={() => setFailed(true)}
        style={{ ...circle, backgroundColor: colours.surface }}
      />
    );
  }
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        ...circle,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colours.selected,
      }}
    >
      <Text style={{ ...type.title3, fontFamily: fontFamily.display, color: colours.text }}>
        {Array.from(name)[0]?.toUpperCase()}
      </Text>
    </View>
  );
}

export default function ApplicantsPage() {
  return <ApplicantScreen />;
}

export function ApplicantScreen({ shortlist = false }: { shortlist?: boolean }) {
  const { token } = useSession();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Applicants
      key={`${id}:${token}:${shortlist}`}
      id={id}
      token={token}
      shortlist={shortlist}
      onHire={(applicationId) =>
        router.push({
          pathname: '/jobs/[id]/applicants/[applicationId]/hire',
          params: { id, applicationId },
        })
      }
      onMessage={(applicationId) => router.push({ pathname: '/chats/[applicationId]', params: { applicationId } })}
      onBack={() => router.navigate({ pathname: shortlist ? '/jobs/[id]/applicants' : '/jobs/[id]', params: { id } })}
      onOpenShortlist={() => router.push({ pathname: '/jobs/[id]/shortlist', params: { id } })}
      onProfile={(workerId) => router.push({ pathname: '/workers/[id]', params: { id: workerId } })}
    />
  );
}

function Applicants({
  id,
  token,
  shortlist,
  onOpenShortlist,
  onBack,
  onHire,
  onMessage,
  onProfile,
}: {
  id: string;
  token: string | null | undefined;
  shortlist: boolean;
  onOpenShortlist(): void;
  onBack(): void;
  onHire(applicationId: string): void;
  onMessage(applicationId: string): void;
  onProfile(workerId: string): void;
}) {
  const { colours } = useTheme();
  const disableWrites = blocksOfflineAction(useOffline(), 'write');
  const [result, setResult] = useState<JobApplicant[] | string>();
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState<string>();
  const [saveError, setSaveError] = useState<{ id: string; code: string }>();
  const pending = useRef<Promise<void> | undefined>(undefined);

  const [layout, setLayout] = useState<Layout>('list');
  const [reviewed, setReviewed] = useState<string[]>([]);
  const [undo, setUndo] = useState<PendingReject>(null);
  const [rejecting, setRejecting] = useState<string[]>([]);
  const chosenLayout = useRef(false);
  const rejectionWrites = useRef(new Map<string, Promise<void>>());
  const [undoWindow] = useState(() => createUndoWindow(setUndo, (card) => {
    if (!token) return;
    const applicationId = card.application_id;
    setRejecting((previous) => [...previous, applicationId]);
    const write = rejectApplication({ baseUrl: apiBaseUrl, getToken: () => token }, applicationId)
      .then((application) => {
        setResult((previous) => Array.isArray(previous)
          ? previous.map((row) => row.application_id === application.id
            ? { ...row, status: application.status, shortlisted: false }
            : row)
          : previous);
      }, (error: unknown) => {
        setSaveError({ id: applicationId, code: error instanceof ApiError ? error.code : 'unknown' });
      }).finally(() => {
        rejectionWrites.current.delete(applicationId);
        setRejecting((previous) => previous.filter((id) => id !== applicationId));
      });
    rejectionWrites.current.set(applicationId, write);
  }, { setTimeout, clearTimeout }));

  useEffect(() => {
    if (shortlist) return;
    let active = true;
    void SecureStore.getItemAsync(layoutKey).then((stored) => {
      if (active && !chosenLayout.current && stored === 'cards') setLayout('cards');
    }, () => {});
    return () => { active = false; };
  }, [shortlist]);

  function chooseLayout(next: Layout) {
    chosenLayout.current = true;
    undoWindow.flush();
    setLayout(next);
    void SecureStore.setItemAsync(layoutKey, next).catch(() => {});
  }

  async function openShortlist() {
    undoWindow.flush();
    await Promise.all(rejectionWrites.current.values());
    onOpenShortlist();
  }

  function updateShortlist(applicationId: string, shortlisted: boolean, reviewedName?: string) {
    if (disableWrites || !token || pending.current) return;
    setSaving(applicationId);
    setSaveError(undefined);
    pending.current = setShortlisted({ baseUrl: apiBaseUrl, getToken: () => token }, applicationId, shortlisted)
      .then((application) => {
        setResult((previous) => Array.isArray(previous)
          ? previous.map((card) => card.application_id === application.id
            ? { ...card, shortlisted: application.shortlisted }
            : card)
          : previous);
        if (reviewedName !== undefined) {
          setReviewed((previous) => [...previous, applicationId]);
          AccessibilityInfo.announceForAccessibility(t.shortlistedApplicant.replace('{name}', reviewedName));
        }
      }, (error: unknown) => {
        setSaveError({ id: applicationId, code: error instanceof ApiError ? error.code : 'unknown' });
      }).finally(() => {
        pending.current = undefined;
        setSaving(undefined);
      });
  }
  const error =
    token === null ? 'unauthenticated' : typeof result === 'string' ? result : undefined;
  const heading = { ...type.title3, fontFamily: fontFamily.display, color: colours.text };

  // Send a pending rejection when the app leaves the foreground; timers stop in the background.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') undoWindow.flush();
    });
    return () => subscription.remove();
  }, [undoWindow]);

  useFocusEffect(useCallback(() => {
    if (!token) return;
    setResult(undefined);
    setSaveError(undefined);
    let active = true;
    void (async () => {
      await Promise.all([pending.current, ...rejectionWrites.current.values()]);
      if (!active) return;
      return getJobApplicants({ baseUrl: apiBaseUrl, getToken: () => token }, id).then(
        (applicants) => {
          if (active) setResult(applicants);
        },
        (error: unknown) => {
          if (active) setResult(error instanceof ApiError ? error.code : 'unknown');
        },
      );
    })();
    return () => {
      active = false;
      undoWindow.flush();
    };
  }, [id, token, attempt, undoWindow]));

  const isDeck = !shortlist && layout === 'cards';
  const visible = Array.isArray(result)
    ? result.filter((card) => card.application_id !== undo?.value.application_id && !rejecting.includes(card.application_id))
    : undefined;
  const hasApplicants = Array.isArray(result) && result.length > 0;
  const card = visible?.find((row) => row.status === 'pending' && !reviewed.includes(row.application_id));
  const selected = visible
    ? visible.filter((applicant) => applicant.status === 'pending' && applicant.shortlisted)
    : [];
  const cards = visible ? isDeck ? (card ? [card] : []) : shortlist ? selected : visible : undefined;

  function reject(card: JobApplicant) {
    if (disableWrites || pending.current) return;
    setSaveError(undefined);
    undoWindow.stage(card);
    if (Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(t.rejectedApplicant.replace('{name}', card.worker.first_name ?? t.fallbackName));
    }
  }

  const header = (
    <View style={{ gap: space[4] }}>
      <Title>{shortlist ? s.title : t.title}</Title>
      {!shortlist && cards && (
        <Button quiet label={s.count.replace('{count}', String(selected.length))} disabled={saving !== undefined} onPress={() => { void openShortlist(); }} />
      )}
      {!shortlist && (
        <View accessibilityRole="radiogroup" accessibilityLabel={t.layout} style={{ flexDirection: 'row', gap: space[2] }}>
          {(['cards', 'list'] as const).map((choice) => (
            <Pressable
              key={choice}
              accessibilityRole="radio"
              accessibilityLabel={t[choice]}
              accessibilityState={{ checked: layout === choice }}
              onPress={() => { if (layout !== choice || !chosenLayout.current) chooseLayout(choice); }}
              style={{
                flex: 1, minHeight: size.touchMin, alignItems: 'center', justifyContent: 'center',
                borderWidth: 1, borderColor: colours.borderStrong, borderRadius: radius.md,
                backgroundColor: layout === choice ? colours.selected : colours.surface,
              }}
            >
              <Text style={{ ...type.button, fontFamily: fontFamily.text, color: colours.text }}>
                {t[choice]}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {isDeck && undo && (
        <View style={{ backgroundColor: colours.surface, padding: space[2], borderRadius: radius.md }}>
          <View accessibilityLiveRegion="polite">
            <Body>{t.rejectedApplicant.replace('{name}', undo.value.worker.first_name ?? t.fallbackName)}</Body>
          </View>
          <Body>{undo.seconds === 1 ? t.undoLastSecond : t.undoCountdown.replace('{seconds}', String(undo.seconds))}</Body>
          <Button quiet label={t.undo} onPress={() => { undoWindow.undo(); }} />
        </View>
      )}
      {isDeck && saveError && (
        <ErrorText>{saveError.code === 'not_found' ? s.missing : errorText(saveError.code)}</ErrorText>
      )}
      {error && (
        <>
          {error === 'id_not_verified' ? <NotVerified /> : <ErrorText>{error === 'permission_denied' ? t.notAllowed : errorText(error)}</ErrorText>}
          {token && error !== 'permission_denied' && error !== 'id_not_verified' && (
            <Button
              label={t.retry}
              onPress={() => {
                setResult(undefined);
                setAttempt((previous) => previous + 1);
              }}
            />
          )}
        </>
      )}
    </View>
  );
  const empty = error ? undefined : (result === undefined ? (
    <LoadingState label={shortlist ? s.loading : t.loading} />
  ) : (
    <View accessibilityLiveRegion="polite">
      <Text accessibilityRole="header" style={heading}>
        {isDeck && hasApplicants ? t.emptyDeck : shortlist ? s.empty : t.empty}
      </Text>
      {isDeck && hasApplicants
        ? <Button quiet label={t.viewList} onPress={() => chooseLayout('list')} />
        : <Body>{shortlist ? s.emptyHint : t.emptyHint}</Body>}
    </View>
  ));
  const footer = (
    <View style={{ gap: space[4] }}>
      {isDeck && card && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Button action="write" quiet label={t.reject} disabled={saving !== undefined} onPress={() => reject(card)} />
          <Button action="write"
            label={saving === undefined ? s.add : s.saving}
            disabled={saving !== undefined}
            onPress={() => updateShortlist(card.application_id, true, card.worker.first_name ?? t.fallbackName)}
          />
        </View>
      )}
      <Button quiet label={shortlist ? s.back : t.back} onPress={onBack} />
    </View>
  );

  return (
    <Screen>
      <FlatList
        data={error ? [] : cards}
        keyExtractor={(item) => item.application_id}
        contentContainerStyle={{ gap: space[2], paddingBottom: space[4] }}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        renderItem={({ item }) => {
          const { application_id, worker, offering, note, status, shortlisted, reason } = item;
          const shortlistCard = () => updateShortlist(application_id, true, worker.first_name ?? t.fallbackName);
          const rejectCard = () => reject(item);
          const details = (
            <View
              style={{
                gap: space[1],
                padding: space[3],
                borderWidth: 1,
                borderColor: colours.borderStrong,
                borderRadius: radius.md,
              }}
            >
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={en.workerProfile.viewProfile.replace(
                  '{name}',
                  worker.first_name ?? t.fallbackName,
                )}
                accessibilityActions={isDeck && !disableWrites && saving === undefined ? [
                  { name: 'shortlist', label: s.add },
                  { name: 'reject', label: t.reject },
                ] : undefined}
                onAccessibilityAction={isDeck ? ({ nativeEvent }) => {
                  if (saving !== undefined) return;
                  if (nativeEvent.actionName === 'shortlist') shortlistCard();
                  if (nativeEvent.actionName === 'reject') rejectCard();
                } : undefined}
                onPress={() => onProfile(worker.id)}
                style={{ flexDirection: 'row', alignItems: 'center', minHeight: size.touchMin, gap: space[2] }}
              >
                <ApplicantAvatar
                  key={worker.photo_url}
                  photoUrl={worker.photo_url}
                  name={worker.first_name ?? t.fallbackName}
                />
                <Text accessibilityRole="header" style={{ ...heading, flexShrink: 1 }}>
                  {worker.first_name ?? t.fallbackName}
                </Text>
              </Pressable>
              <Body>{applicantReasonText(reason)}</Body>
              {worker.id_verified && <Body>{t.idVerified}</Body>}
              {offering.rate_cents !== null && (
                <Body>
                  {t.rate.replace(
                    '{rate}',
                    formatMoney(offering.rate_cents, offering.currency),
                  )}
                </Body>
              )}
              <Body>{t.jobsCompleted.replace('{count}', String(offering.jobs_completed))}</Body>
              <Body>
                {offering.rating_avg === null
                  ? t.noRatings
                  : t.rating.replace('{rating}', String(offering.rating_avg))}
              </Body>
              {note && <Body secondary={false}>{note}</Body>}
              <Body>{t.statuses[status]}</Body>
              <Button quiet label={en.chat.message} onPress={() => onMessage(application_id)} />
              {!isDeck && status === 'pending' && (
                <Button action="write"
                  quiet
                  label={saving === application_id ? s.saving : shortlist ? s.remove : shortlisted ? s.onShortlist : s.add}
                  disabled={saving !== undefined}
                  onPress={() => updateShortlist(application_id, !shortlisted)}
                />
              )}
              {!isDeck && saveError?.id === application_id && (
                <ErrorText>{saveError.code === 'not_found' ? s.missing : errorText(saveError.code)}</ErrorText>
              )}
              {!isDeck && status === 'pending' && (
                <Button
                  quiet
                  label={en.confirmHire.hire}
                  onPress={() => onHire(application_id)}
                />
              )}
            </View>
          );
          return isDeck ? (
            <DraggableCard
              key={application_id}
              disabled={disableWrites || saving !== undefined}
              onReject={rejectCard}
              onShortlist={shortlistCard}
            >
              {details}
            </DraggableCard>
          ) : details;
        }}
      />
    </Screen>
  );
}
