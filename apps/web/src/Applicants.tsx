'use client';

import { ApiError, blocksOfflineAction, getJobApplicants, rejectApplication, setShortlisted } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { applicantReasonText, en, errorText } from '@jeeker/i18n';
import { createUndoWindow, formatMoney, type JobApplicant } from '@jeeker/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { LoadingState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useOffline } from './connectivity';
import { useSession } from './session';
import { NotVerified } from './NotVerified';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.applicants;
const s = en.shortlist;
const layoutKey = 'jeeker-applicants-layout';
type Layout = 'cards' | 'list';
type PendingReject = { value: JobApplicant; seconds: number } | null;

type Deck = {
  layout: Layout;
  card?: JobApplicant;
  hasApplicants: boolean;
  onLayout: (layout: Layout) => void;
  onReject: (card: JobApplicant) => void;
  onShortlist: (card: JobApplicant) => void;
  onUndo: () => void;
  pending: PendingReject;
  announcement: string;
};

function reviewKeys(event: KeyboardEvent, deck: Deck, saving?: string) {
  if (event.defaultPrevented || event.repeat) return;
  const undo = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
    && event.key.toLowerCase() === 'z' && deck.pending;
  if (undo) {
    event.preventDefault();
    deck.onUndo();
  } else if (deck.card && saving === undefined && !event.ctrlKey && !event.metaKey && !event.altKey
    && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
    event.preventDefault();
    if (event.key === 'ArrowRight') deck.onShortlist(deck.card);
    else deck.onReject(deck.card);
  }
}

export function ApplicantAvatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  const [failed, setFailed] = useState(false);
  const circle = {
    width: size.controlMd,
    height: size.controlMd,
    borderRadius: radius.full,
    flexShrink: 0,
  };
  if (photoUrl && !failed) {
    return (
      <img
        src={photoUrl}
        alt={t.photoLabel.replace('{name}', name)}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        style={{ ...circle, backgroundColor: c('surface'), objectFit: 'cover' }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      style={{
        ...circle,
        ...text(type.title3),
        display: 'grid',
        placeItems: 'center',
        backgroundColor: c('selected'),
      }}
    >
      {Array.from(name)[0]?.toUpperCase()}
    </span>
  );
}

export function ApplicantsView({
  id,
  result,
  onRetry,
  shortlist = false,
  onShortlist,
  saving,
  saveError,
  deck,
  onOpenShortlist,
}: {
  id: string;
  result: JobApplicant[] | string | undefined;
  onRetry?: () => void;
  shortlist?: boolean;
  onShortlist?: (id: string, shortlisted: boolean) => void;
  saving?: string;
  saveError?: { id: string; code: string };
  deck?: Deck;
  onOpenShortlist?: () => boolean;
}) {
  const drag = useRef<{ id: number; x: number } | null>(null);
  const [offset, setOffset] = useState(0);
  const isDeck = deck?.layout === 'cards';
  const deckRegion = useRef<HTMLElement>(null);

  function startDrag(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || saving !== undefined
      || (event.target as Element).closest('a, button')) return;
    drag.current = { id: event.pointerId, x: event.clientX };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function resetDrag() {
    drag.current = null;
    setOffset(0);
  }

  function endDrag(event: PointerEvent) {
    if (drag.current?.id !== event.pointerId) return;
    const dx = event.clientX - drag.current.x;
    resetDrag();
    if (!deck?.card || saving !== undefined) return;
    if (dx >= size.touchMin) deck.onShortlist(deck.card);
    if (dx <= -size.touchMin) deck.onReject(deck.card);
  }
  const selected = Array.isArray(result)
    ? result.filter((applicant) => applicant.status === 'pending' && applicant.shortlisted)
    : [];
  const cards = Array.isArray(result)
    ? isDeck ? (deck.card ? [deck.card] : []) : shortlist ? selected : result
    : undefined;
  const rejectionMessage = deck?.pending
    ? t.rejectedApplicant.replace('{name}', deck.pending.value.worker.first_name ?? t.fallbackName)
    : undefined;
  const shortlistLabel = s.count.replace('{count}', String(selected.length));
  const shortlistStyle = { ...text(type.button), display: 'grid', placeItems: 'center', minHeight: size.touchMin };
  return (
    <Screen>
      <Title>{shortlist ? s.title : t.title}</Title>
      {!shortlist && cards && (saving !== undefined ? (
        <span role="link" aria-disabled="true" className="jk-btn" style={{ ...shortlistStyle, color: c('textSecondary') }}>
          {shortlistLabel}
        </span>
      ) : (
        <Link
          href={`/jobs/${id}/shortlist`}
          onNavigate={(event) => { if (onOpenShortlist?.()) event.preventDefault(); }}
          className="jk-btn"
          style={{ ...shortlistStyle, color: c('link') }}
        >
          {shortlistLabel}
        </Link>
      ))}
      {result === undefined && (
        <LoadingState label={shortlist ? s.loading : t.loading} />
      )}
      {typeof result === 'string' && (
        <>
          {result === 'id_not_verified' ? <NotVerified /> : <ErrorText>{result === 'permission_denied' ? t.notAllowed : errorText(result)}</ErrorText>}
          {onRetry && result !== 'permission_denied' && result !== 'id_not_verified' && (
            <Button label={t.retry} onClick={onRetry} />
          )}
        </>
      )}
      <section
        ref={deckRegion}
        tabIndex={isDeck ? -1 : undefined}
        aria-label={isDeck ? t.title : undefined}
        aria-keyshortcuts={isDeck ? 'ArrowRight ArrowLeft Control+Z Meta+Z' : undefined}
        onKeyDown={isDeck ? (event) => {
          reviewKeys(event, deck, saving);
          if (event.defaultPrevented) resetDrag();
        } : undefined}
        style={{ display: 'grid', gap: space[3] }}
      >
      {deck && (
        <div role="group" aria-label={t.layout} style={{ display: 'flex', gap: space[2] }}>
          {(['cards', 'list'] as const).map((layout) => (
            <button
              key={layout}
              type="button"
              className="jk-btn"
              aria-pressed={deck.layout === layout}
              onClick={() => { resetDrag(); deck.onLayout(layout); }}
              style={{
                ...text(type.button), flex: 1, minHeight: size.touchMin, borderRadius: radius.md,
                border: `1px solid ${c('borderStrong')}`, color: c('text'),
                backgroundColor: c(deck.layout === layout ? 'selected' : 'surface'),
              }}
            >
              {t[layout]}
            </button>
          ))}
        </div>
      )}
      {isDeck && (
        <div aria-live="polite" aria-atomic="true">
          {rejectionMessage ? (
            <div style={{ backgroundColor: c('surface'), padding: space[2], borderRadius: radius.md }}>
              <Body>{rejectionMessage}</Body>
              <span aria-hidden="true" style={text(type.bodyLg)}>
                {deck.pending!.seconds === 1
                  ? t.undoLastSecond
                  : t.undoCountdown.replace('{seconds}', String(deck.pending!.seconds))}
              </span>
              <Button quiet label={t.undo} onClick={() => { deckRegion.current?.focus(); deck.onUndo(); }} />
            </div>
          ) : deck.announcement && <Body>{deck.announcement}</Body>}
        </div>
      )}
      {isDeck && saveError && (
        <ErrorText>{saveError.code === 'not_found' ? s.missing : errorText(saveError.code)}</ErrorText>
      )}
      {cards &&
        (cards.length === 0 ? (
          <section role="status">
            <h2 style={{ ...text(type.title3), margin: 0 }}>{isDeck && deck.hasApplicants ? t.emptyDeck : shortlist ? s.empty : t.empty}</h2>
            {isDeck && deck.hasApplicants
              ? <Button quiet label={t.viewList} onClick={() => deck.onLayout('list')} />
              : <Body>{shortlist ? s.emptyHint : t.emptyHint}</Body>}
          </section>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: space[2] }}>
            {cards.map(({ application_id, worker, offering, note, status, shortlisted, reason }) => (
              <li
                key={application_id}
                onPointerDown={isDeck ? startDrag : undefined}
                onPointerMove={isDeck ? (event) => {
                  if (drag.current?.id === event.pointerId) setOffset(event.clientX - drag.current.x);
                } : undefined}
                onPointerUp={isDeck ? endDrag : undefined}
                onLostPointerCapture={isDeck ? resetDrag : undefined}
                onPointerCancel={isDeck ? resetDrag : undefined}
                style={{
                  display: 'grid',
                  gap: space[1],
                  padding: space[3],
                  minWidth: 0,
                  border: `1px solid ${c('borderStrong')}`,
                  borderRadius: radius.md,
                  overflowWrap: 'anywhere',
                  ...(isDeck && {
                    touchAction: 'pan-y', userSelect: 'none', transform: `translateX(${offset}px)`,
                  }),
                }}
              >
                <Link
                  href={`/workers/${worker.id}`}
                  aria-label={en.workerProfile.viewProfile.replace(
                    '{name}',
                    worker.first_name ?? t.fallbackName,
                  )}
                  style={{ display: 'flex', alignItems: 'center', gap: space[2], minHeight: size.touchMin, minWidth: size.touchMin, color: 'inherit' }}
                >
                  <ApplicantAvatar
                    key={worker.photo_url}
                    photoUrl={worker.photo_url}
                    name={worker.first_name ?? t.fallbackName}
                  />
                  <h2 style={{ ...text(type.title3), margin: 0 }}>
                    {worker.first_name ?? t.fallbackName}
                  </h2>
                </Link>
                <Body>{applicantReasonText(reason)}</Body>
                {worker.id_verified && <Body>{t.idVerified}</Body>}
                {offering.rate_cents !== null && (
                  <Body>
                    {t.rate.replace('{rate}', formatMoney(offering.rate_cents, offering.currency))}
                  </Body>
                )}
                <Body>{t.jobsCompleted.replace('{count}', String(offering.jobs_completed))}</Body>
                <Body>
                  {offering.rating_avg === null
                    ? t.noRatings
                    : t.rating.replace('{rating}', String(offering.rating_avg))}
                </Body>
                {note && <Body>{note}</Body>}
                <Body>{t.statuses[status]}</Body>
                <Link href={`/chats/${application_id}`} className="jk-btn" style={{
                  ...text(type.button), display: 'inline-flex', alignItems: 'center', minHeight: size.touchMin, color: c('link'),
                }}>{en.chat.message}</Link>
                {!isDeck && status === 'pending' && onShortlist && (
                  <Button action="write"
                    quiet
                    label={saving === application_id ? s.saving : shortlist ? s.remove : shortlisted ? s.onShortlist : s.add}
                    disabled={saving !== undefined}
                    onClick={() => onShortlist(application_id, !shortlisted)}
                  />
                )}
                {!isDeck && saveError?.id === application_id && (
                  <ErrorText>{saveError.code === 'not_found' ? s.missing : errorText(saveError.code)}</ErrorText>
                )}
                {!isDeck && status === 'pending' && (
                  <Link
                    href={`/jobs/${id}/applicants/${application_id}/hire`}
                    className="jk-btn"
                    style={{
                      ...text(type.button),
                      display: 'grid',
                      placeItems: 'center',
                      justifySelf: 'start',
                      minHeight: size.touchMin,
                      minWidth: size.touchMin,
                      paddingInline: space[3],
                      color: c('link'),
                    }}
                  >
                    {en.confirmHire.hire}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        ))}
      {isDeck && deck.card && (
        <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap' }}>
          <Button action="write"
            quiet
            label={t.reject}
            disabled={saving !== undefined}
            onClick={() => { deckRegion.current?.focus(); deck.onReject(deck.card!); }}
          />
          <Button action="write"
            label={saving === undefined ? s.add : s.saving}
            disabled={saving !== undefined}
            onClick={() => { deckRegion.current?.focus(); deck.onShortlist(deck.card!); }}
          />
        </div>
      )}
      </section>
      <Link
        href={shortlist ? `/jobs/${id}/applicants` : `/jobs/${id}`}
        className="jk-btn"
        style={{
          ...text(type.button),
          display: 'grid',
          placeItems: 'center',
          minHeight: size.touchMin,
          color: c('link'),
        }}
      >
        {shortlist ? s.back : t.back}
      </Link>
    </Screen>
  );
}

export default function ApplicantsPage() {
  return <ApplicantScreen />;
}

export function ApplicantScreen({ shortlist = false }: { shortlist?: boolean }) {
  const { token } = useSession();
  const { id } = useParams<{ id: string }>();
  return <Applicants key={`${id}:${token}:${shortlist}`} id={id} token={token} shortlist={shortlist} />;
}

function Applicants({ id, token, shortlist }: { id: string; token: string | null | undefined; shortlist: boolean }) {
  const router = useRouter();
  const disableWrites = blocksOfflineAction(useOffline(), 'write');
  const [result, setResult] = useState<JobApplicant[] | string>();
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState<string>();
  const [saveError, setSaveError] = useState<{ id: string; code: string }>();
  const pending = useRef<Promise<void> | undefined>(undefined);

  const [layout, setLayout] = useState<Layout>('list');
  const [reviewed, setReviewed] = useState<string[]>([]);
  const [undo, setUndo] = useState<PendingReject>(null);
  const [announcement, setAnnouncement] = useState('');
  const [rejecting, setRejecting] = useState<string[]>([]);
  const rejectionWrites = useRef(new Map<string, Promise<void>>());
  const [undoWindow] = useState(() => createUndoWindow(setUndo, (card) => {
    if (!token) return;
    const applicationId = card.application_id;
    setRejecting((previous) => [...previous, applicationId]);
    const write = rejectApplication({
      baseUrl: apiBaseUrl,
      getToken: () => token,
      fetch: (url, init) => fetch(url, { ...init, keepalive: true }),
    }, applicationId).then((application) => {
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
    try {
      if (localStorage.getItem(layoutKey) === 'cards') setLayout('cards');
    } catch { /* The screen still works without browser storage. */ }
    window.addEventListener('pagehide', undoWindow.flush);
    return () => {
      window.removeEventListener('pagehide', undoWindow.flush);
      undoWindow.flush();
    };
  }, [shortlist, undoWindow]);

  function chooseLayout(next: Layout) {
    if (next === layout) return;
    undoWindow.flush();
    setLayout(next);
    try {
      localStorage.setItem(layoutKey, next);
    } catch { /* Keep the in-memory preference. */ }
  }

  function openShortlist() {
    undoWindow.flush();
    if (!rejectionWrites.current.size) return false;
    void Promise.all(rejectionWrites.current.values()).then(() => router.push(`/jobs/${id}/shortlist`));
    return true;
  }

  function updateShortlist(applicationId: string, shortlisted: boolean, card?: JobApplicant) {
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
        if (card) {
          setReviewed((previous) => [...previous, applicationId]);
          setAnnouncement(t.shortlistedApplicant.replace('{name}', card.worker.first_name ?? t.fallbackName));
        }
      }, (error: unknown) => {
        setSaveError({ id: applicationId, code: error instanceof ApiError ? error.code : 'unknown' });
      }).finally(() => {
        pending.current = undefined;
        setSaving(undefined);
      });
  }

  useEffect(() => {
    if (!token) return;
    let active = true;
    getJobApplicants({ baseUrl: apiBaseUrl, getToken: () => token }, id).then(
      (applicants) => {
        if (active) setResult(applicants);
      },
      (error: unknown) => {
        if (active) setResult(error instanceof ApiError ? error.code : 'unknown');
      },
    );
    return () => {
      active = false;
    };
  }, [id, token, attempt]);

  const visible = Array.isArray(result)
    ? result.filter((card) => card.application_id !== undo?.value.application_id && !rejecting.includes(card.application_id))
    : result;
  const card = Array.isArray(visible)
    ? visible.find((row) => row.status === 'pending' && !reviewed.includes(row.application_id))
    : undefined;

  return (
    <ApplicantsView
      id={id}
      shortlist={shortlist}
      onShortlist={updateShortlist}
      saving={saving}
      saveError={saveError}
      result={token === null ? 'unauthenticated' : visible}
      onOpenShortlist={openShortlist}
      deck={shortlist ? undefined : {
        layout, card, hasApplicants: Array.isArray(result) && result.length > 0, pending: undo, announcement,
        onLayout: chooseLayout,
        onShortlist: (card) => updateShortlist(card.application_id, true, card),
        onReject: (card) => {
          if (disableWrites || pending.current) return;
          setSaveError(undefined);
          setAnnouncement('');
          undoWindow.stage(card);
        },
        onUndo: () => {
          if (undoWindow.undo()) setAnnouncement(t.undone);
        },
      }}
      onRetry={
        token
          ? () => {
              setResult(undefined);
              setAttempt((previous) => previous + 1);
            }
          : undefined
      }
    />
  );
}
