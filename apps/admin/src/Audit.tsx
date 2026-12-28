import { en } from '@jeeker/i18n';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { LoadingState, EmptyState, ErrorState, RequestState, requestFailure } from './ScreenState';
import {
  ApiError,
  listAuditLog,
  listStaff,
  newIdempotencyKey,
  setAdminLevel,
} from '../../../packages/api-client/src';
import {
  ADMIN_LEVELS,
  formatMoney,
  type AdminLevel,
  type AuditLogItem,
  type StaffMember,
} from '../../../packages/shared/src';

const t = en.admin;
const a = t.audit;

type Options = { baseUrl: string; getToken: () => string };
type Exit = (message?: string) => void;

const TARGET_TYPES = Object.keys(a.types) as (keyof typeof a.types)[];
const levelName = (level: string | null) =>
  level ? ((t.levels as Record<string, string>)[level] ?? level) : a.noLevel;

/** Maps a failure to staff-facing text, or leaves the console when the session ended. */
function failureText(
  failure: unknown,
  onExit: Exit,
  fallback: string,
  forbidden: string = a.forbidden,
) {
  if (!(failure instanceof ApiError)) return fallback;
  if (failure.status === 401) onExit(t.expired);
  if (failure.status === 403) return forbidden;
  if (failure.status === 404) return a.notFound;
  if (failure.status === 409) return a.notStaff;
  return requestFailure(failure, fallback);
}

function entryText(entry: AuditLogItem) {
  if (entry.kind === 'money') {
    return [
      a.money[entry.type],
      formatMoney(entry.amountCents, entry.currency),
      entry.bookingId.slice(0, 8),
    ].join(' · ');
  }
  const action = (a.actions as Record<string, string>)[entry.action] ?? a.otherAction;
  return `${entry.actorFirstName ?? a.unnamed} · ${action}`;
}

function detailText(entry: AuditLogItem) {
  if (entry.kind !== 'admin') return null;
  const { from, to, reason } = entry.details as {
    from?: string | null;
    to?: string | null;
    reason?: unknown;
  };
  if (entry.action === 'admin_level.set') {
    return a.levelChange
      .replace('{from}', levelName(from ?? null))
      .replace('{to}', levelName(to ?? null));
  }
  return typeof reason === 'string' ? a.reason.replace('{reason}', () => reason) : null;
}

/** A-09: the audit log and admin levels. Super admin only. */
export function Audit({
  options,
  selfId,
  onBack,
  onExit,
}: {
  options: Options;
  selfId: string;
  onBack: () => void;
  onExit: Exit;
}) {
  return (
    <section className="console-overview" aria-labelledby="audit-title">
      <h1 id="audit-title">{a.title}</h1>
      <button type="button" onClick={onBack}>
        {a.back}
      </button>
      <Staff options={options} selfId={selfId} onExit={onExit} />
      <Log options={options} onExit={onExit} />
    </section>
  );
}

function Log({ options, onExit }: { options: Options; onExit: Exit }) {
  const [filter, setFilter] = useState('');
  const [entries, setEntries] = useState<AuditLogItem[]>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<{ status?: number; code?: string; message: string }>();
  const [more, setMore] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setEntries(undefined);
    void listAuditLog(options, { targetType: filter || undefined })
      .then((result) => {
        if (!active) return;
        setEntries(result.entries);
        setCursor(result.nextCursor);
      })
      .catch((failure: unknown) => {
        if (active) {
        setError(failure instanceof ApiError ? failure : { message: a.error });
        if (failure instanceof ApiError && failure.status === 401) onExit(t.expired);
      }
      });
    return () => {
      active = false;
    };
  }, [options, filter, retry, onExit]);

  async function loadMore() {
    if (!cursor || more) return;
    setMore(true);
    setError(undefined);
    try {
      const result = await listAuditLog(options, { cursor, targetType: filter || undefined });
      setEntries((current) => [...(current ?? []), ...result.entries]);
      setCursor(result.nextCursor);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure : { message: a.error });
      if (failure instanceof ApiError && failure.status === 401) onExit(t.expired);
    } finally {
      setMore(false);
    }
  }

  return (
    <section aria-label={a.title}>
      <label>
        {a.filterLabel}
        <select
          value={filter}
          onChange={(event) => {
            setError(undefined);
            setFilter(event.target.value);
          }}
        >
          <option value="">{a.filterAll}</option>
          {TARGET_TYPES.map((type) => (
            <option key={type} value={type}>
              {a.types[type]}
            </option>
          ))}
        </select>
      </label>
      {entries ? (
        <>
          {entries.length === 0 && <EmptyState message={a.empty} />}
          <ul className="console-list">
            {entries.map((entry) => (
              <li className="console-panel" key={`${entry.kind}:${entry.id}`}>
                <span>
                  {entryText(entry)} · {new Date(entry.createdAt).toLocaleString()}
                </span>
                {detailText(entry) && <small> {detailText(entry)}</small>}
              </li>
            ))}
          </ul>
          {error && <ErrorState message={requestFailure(error, error.message)} />}
          {more && <LoadingState label={a.loadingMore} />}
          {cursor && (
            <button
              className="console-primary"
              disabled={more}
              type="button"
              onClick={() => void loadMore()}
            >
              {error ? t.retry : a.loadMore}
            </button>
          )}
        </>
      ) : <RequestState error={error} loading={a.loading}
        retry={() => { setError(undefined); setRetry((count) => count + 1); }} />}
    </section>
  );
}

function Staff({ options, selfId, onExit }: { options: Options; selfId: string; onExit: Exit }) {
  const [staff, setStaff] = useState<StaffMember[]>();
  const [error, setError] = useState<{ status?: number; code?: string; message: string }>();
  const [retry, setRetry] = useState(0);
  const [editing, setEditing] = useState<string>();
  const [level, setLevel] = useState<AdminLevel>('support');
  const [newId, setNewId] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  // The same key retries the same change. Any change to the request is a different one.
  const key = useRef({ id: newIdempotencyKey(), request: '' });

  useEffect(() => {
    let active = true;
    void listStaff(options)
      .then((result) => {
        if (active) setStaff(result.staff);
      })
      .catch((failure: unknown) => {
        if (active) {
        setError(failure instanceof ApiError ? failure : { message: a.staffError });
        if (failure instanceof ApiError && failure.status === 401) onExit(t.expired);
      }
      });
    return () => {
      active = false;
    };
  }, [options, retry, onExit]);

  async function save(target: string, to: AdminLevel | null) {
    if (busy) return;
    const request = `${target}:${to}`;
    if (key.current.request !== request) key.current = { id: newIdempotencyKey(), request };
    setBusy(true);
    setSaveError(undefined);
    try {
      await setAdminLevel(options, target, { level: to }, key.current.id);
      key.current = { id: newIdempotencyKey(), request: '' };
      setEditing(undefined);
      setNewId('');
      setStaff(undefined);
      setRetry((count) => count + 1);
    } catch (failure) {
      setSaveError(failureText(failure, onExit, a.saveError, a.ownRow));
    } finally {
      setBusy(false);
    }
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const target = newId.trim();
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(target))
      return setSaveError(a.addInvalid);
    void save(target, level);
  }

  const picker = (label: string) => (
    <select
      aria-label={label}
      value={level}
      onChange={(event) => setLevel(event.target.value as AdminLevel)}
    >
      {ADMIN_LEVELS.map((candidate) => (
        <option key={candidate} value={candidate}>
          {levelName(candidate)}
        </option>
      ))}
    </select>
  );

  return (
    <section aria-labelledby="staff-title">
      <h2 id="staff-title">{a.staffTitle}</h2>
      {staff ? (
        <>
          {staff.length === 0 && <EmptyState message={a.staffEmpty} />}
          <ul className="console-list">
            {staff.map((member) => {
              const name = member.firstName ?? a.unnamed;
              return (
                <li className="console-panel console-row" key={member.id}>
                  <span>
                    {a.staffLevel
                      .replace('{name}', () => name)
                      .replace('{level}', levelName(member.level))}
                  </span>
                  {member.id === selfId ? (
                    <span>{a.you}</span>
                  ) : editing === member.id ? (
                    <span className="console-actions">
                      {picker(a.levelFor.replace('{name}', () => name))}
                      <button
                        className="console-primary"
                        disabled={busy}
                        type="button"
                        onClick={() => void save(member.id, level)}
                      >
                        {busy ? a.saving : a.save}
                      </button>
                      <button
                        disabled={busy}
                        type="button"
                        onClick={() => {
                          setEditing(undefined);
                          setSaveError(undefined);
                        }}
                      >
                        {a.cancel}
                      </button>
                    </span>
                  ) : (
                    <span className="console-actions">
                      <button
                        type="button"
                        onClick={() => {
                          setLevel(member.level);
                          setEditing(member.id);
                          setSaveError(undefined);
                        }}
                      >
                        {a.change.replace('{name}', () => name)}
                      </button>
                      <button
                        disabled={busy}
                        type="button"
                        onClick={() => void save(member.id, null)}
                      >
                        {a.remove.replace('{name}', () => name)}
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <form onSubmit={add}>
            <h3>{a.addTitle}</h3>
            <label>
              {a.addId}
              <input
                autoComplete="off"
                value={newId}
                onChange={(event) => setNewId(event.target.value)}
              />
            </label>
            {picker(a.addLevel)}
            <button className="console-primary" disabled={busy} type="submit">
              {a.add}
            </button>
          </form>
          {saveError && <p role="alert">{saveError}</p>}
        </>
      ) : <RequestState error={error} loading={a.staffLoading}
        retry={() => { setError(undefined); setRetry((count) => count + 1); }} />}
    </section>
  );
}
