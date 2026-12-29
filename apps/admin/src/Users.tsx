import { en } from '@jeeker/i18n';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { LoadingState, EmptyState, RequestState, requestFailure } from './ScreenState';
import {
  ApiError,
  getAdminUser,
  newIdempotencyKey,
  searchUsers,
  setUserSuspended,
} from '../../../packages/api-client/src';
import {
  E164_PATTERN,
  USER_SEARCH_MIN_CHARS,
  type AdminLevel,
  type AdminUserDetail,
  type AdminUserSummary,
} from '../../../packages/shared/src';

const t = en.admin;
const u = t.users;

type Options = { baseUrl: string; getToken: () => string };
type Exit = (message?: string) => void;

/** Maps a failure to staff-facing text, or leaves the console when the session ended. */
function failureText(failure: unknown, onExit: Exit, fallback: string) {
  if (!(failure instanceof ApiError)) return fallback;
  if (failure.status === 401) onExit(t.expired);
  if (failure.status === 403) return u.forbidden;
  if (failure.status === 404) return u.notFound;
  return requestFailure(failure, fallback);
}

const displayName = (user: AdminUserSummary) =>
  user.firstName
    ? u.nameLine.replace('{first}', () => user.firstName!).replace('{initial}', () => user.lastInitial ?? '').trim()
    : u.unnamed;

/** A-07: find a user, read their account and history, and (moderators and super admins) suspend or restore. */
export function Users({
  options,
  selfId,
  adminLevel,
  initialId,
  backLabel,
  onBack,
  onExit,
}: {
  options: Options;
  selfId: string;
  adminLevel: AdminLevel;
  /** Opens this account's detail straight away; Back then returns to the caller, which names the way back. */
  initialId?: string;
  backLabel?: string;
  onBack: () => void;
  onExit: Exit;
}) {
  const [text, setText] = useState('');
  const [results, setResults] = useState<AdminUserSummary[]>();
  const [error, setError] = useState<{ status?: number; code?: string; message: string }>();
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | undefined>(initialId);
  const [lastQuery, setLastQuery] = useState('');

  async function search(q: string) {
    setError(undefined);
    setBusy(true);
    setLastQuery(q);
    try {
      setResults((await searchUsers(options, q)).users);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure : { message: u.error });
      if (failure instanceof ApiError && failure.status === 401) onExit(t.expired);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const q = text.trim();
    if (busy) return;
    if (!E164_PATTERN.test(q) && [...q].length < USER_SEARCH_MIN_CHARS) {
      setResults(undefined);
      return setError({ message: u.tooShort });
    }
    void search(q);
  }

  if (selected) {
    return (
      <Detail
        options={options}
        id={selected}
        selfId={selfId}
        adminLevel={adminLevel}
        backLabel={backLabel}
        onBack={initialId ? onBack : () => setSelected(undefined)}
        onExit={onExit}
      />
    );
  }
  return (
    <section className="console-overview" aria-labelledby="users-title">
      <h1 id="users-title">{u.title}</h1>
      <button type="button" onClick={onBack}>
        {u.back}
      </button>
      <form onSubmit={submit}>
        <label>
          {u.searchLabel}
          <input autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <button className="console-primary" disabled={busy} type="submit">
          {busy ? u.searching : u.searchButton}
        </button>
      </form>
      {busy && <LoadingState label={u.searching} />}
      {error && <RequestState error={error} loading={u.searching} onExit={onBack} exitLabel={u.back}
        retry={lastQuery && !results ? () => void search(lastQuery) : undefined} />}
      {results && results.length === 0 && !busy && <EmptyState message={u.empty} />}
      {results && results.length > 0 && (
        <ul className="console-list">
          {results.map((user) => (
            <li className="console-panel console-row" key={user.id}>
              <span>
                {displayName(user)}{user.maskedPhone && ` · ${user.maskedPhone}`}
                {user.suspended && ` · ${u.suspendedBadge}`}
              </span>
              <button type="button" onClick={() => setSelected(user.id)}>
                {u.view.replace('{name}', () => displayName(user))}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Detail({
  options,
  id,
  selfId,
  adminLevel,
  backLabel = u.backToResults,
  onBack,
  onExit,
}: {
  options: Options;
  id: string;
  selfId: string;
  adminLevel: AdminLevel;
  backLabel?: string;
  onBack: () => void;
  onExit: Exit;
}) {
  const [user, setUser] = useState<AdminUserDetail>();
  const [error, setError] = useState<{ status?: number; code?: string; message: string }>();
  const [retry, setRetry] = useState(0);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const [done, setDone] = useState<string>();
  // The same key retries the same change. Any change to the request is a different one.
  const key = useRef({ id: newIdempotencyKey(), request: '' });

  useEffect(() => {
    let active = true;
    void getAdminUser(options, id)
      .then((result) => {
        if (active) setUser(result.user);
      })
      .catch((failure: unknown) => {
        if (!active) return;
        setUser(undefined);
        // The API's own words name a "user"; the console says what it says after a failed save.
        setError(!(failure instanceof ApiError) ? { message: u.detailError }
          : failure.status === 404 ? { status: 404, message: u.notFound } : failure);
      if (failure instanceof ApiError && failure.status === 401) onExit(t.expired);
      });
    return () => {
      active = false;
    };
  }, [options, id, retry, onExit]);

  async function save(suspend: boolean) {
    if (busy) return;
    const note = reason.trim();
    if (suspend && !note) return setSaveError(u.reasonRequired);
    const request = `${suspend}:${note}`;
    if (key.current.request !== request) key.current = { id: newIdempotencyKey(), request };
    setBusy(true);
    setSaveError(undefined);
    try {
      await setUserSuspended(options, id, { suspend, ...(note && { reason: note }) }, key.current.id);
      key.current = { id: newIdempotencyKey(), request: '' };
      setReason('');
      setDone(suspend ? u.suspendedDone : u.restoredDone);
      setRetry((count) => count + 1);
    } catch (failure) {
      setSaveError(failureText(failure, onExit, u.saveError));
    } finally {
      setBusy(false);
    }
  }

  const canAct =
    (adminLevel === 'moderator' || adminLevel === 'super_admin') &&
    user !== undefined &&
    user.id !== selfId &&
    (user.adminLevel === null || adminLevel === 'super_admin');
  const yesNo = (value: boolean) => (value ? u.yes : u.no);

  return (
    <section className="console-overview" aria-labelledby="user-title">
      <h1 id="user-title">{user ? displayName(user) : u.title}</h1>
      <button type="button" disabled={busy} onClick={onBack}>
        {backLabel}
      </button>
      {user ? (
        <>
          <dl className="console-panel">
            <dt>{u.phone}</dt>
            <dd>{user.maskedPhone ?? en.signIn.noPhone}</dd>
            <dt>{u.roles}</dt>
            <dd>{user.roles.length ? user.roles.map((role) => u.role[role]).join(', ') : u.noRoles}</dd>
            <dt>{u.userLevel}</dt>
            <dd>{user.userLevel}</dd>
            <dt>{u.adminLevel}</dt>
            <dd>{user.adminLevel ? t.levels[user.adminLevel] : u.noAdminLevel}</dd>
            <dt>{u.idVerified}</dt>
            <dd>{yesNo(user.idVerified)}</dd>
            <dt>{u.status}</dt>
            <dd>
              {user.suspended
                ? u.suspendedSince.replace(
                    '{date}',
                    user.suspendedAt ? new Date(user.suspendedAt).toLocaleString() : '',
                  )
                : u.active}
            </dd>
            <dt>{u.created}</dt>
            <dd>{new Date(user.createdAt).toLocaleDateString()}</dd>
          </dl>
          <h2>{u.history}</h2>
          <dl className="console-panel">
            {(Object.keys(user.history) as (keyof typeof user.history)[]).map((name) => (
              <div key={name}>
                <dt>{u[name]}</dt>
                <dd>{user.history[name]}</dd>
              </div>
            ))}
          </dl>
          {done && <p role="status">{done}</p>}
          {canAct && (
            <div className="console-panel">
              {!user.suspended && (
                <label>
                  {u.reasonLabel}
                  <textarea
                    maxLength={500}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>
              )}
              <button
                className="console-primary"
                disabled={busy}
                type="button"
                onClick={() => void save(!user.suspended)}
              >
                {user.suspended
                  ? busy ? u.restoring : u.restore
                  : busy ? u.suspending : u.suspend}
              </button>
              {saveError && <p role="alert">{saveError}</p>}
            </div>
          )}
        </>
      ) : <RequestState error={error} loading={u.detailLoading} onExit={onBack} exitLabel={backLabel}
        retry={() => { setError(undefined); setRetry((count) => count + 1); }} />}
    </section>
  );
}
