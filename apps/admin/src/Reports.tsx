import { en } from '@jeeker/i18n';
import { useEffect, useRef, useState } from 'react';

import { JobById } from './Jobs';
import { Users } from './Users';
import { LoadingState, EmptyState, RequestState, NotAllowedState, requestFailure } from './ScreenState';
import { ApiError, decideReport, listOpenReports, newIdempotencyKey } from '../../../packages/api-client/src';
import { REPORT_NOTE_MAX_LENGTH, type AdminLevel, type ReportQueueItem } from '../../../packages/shared/src';

const t = en.admin;
const r = t.reports;

type Options = { baseUrl: string; getToken: () => string };

/** Maps a failure to staff-facing text, or leaves the console when the session ended. */
function failureText(failure: unknown, onExit: (message?: string) => void, fallback: string) {
  if (!(failure instanceof ApiError)) return fallback;
  if (failure.status === 401) onExit(t.expired);
  // The staff permission was checked first, so a 403 on one item is the conflict-of-interest rule.
  if (failure.status === 403) return r.ownRecord;
  if (failure.status === 409) return r.alreadyDecided;
  return requestFailure(failure, fallback);
}

const targetName = (item: ReportQueueItem) => item.target.type === 'job'
  ? r.jobTarget.replace('{title}', () => item.target.type === 'job' ? item.target.title : '')
  : r.userTarget.replace('{name}', () => item.target.type === 'user' ? item.target.firstName ?? r.unnamed : '');

/** A-06: open reports about users and jobs, with action and dismiss. */
export function Reports({ options, selfId, adminLevel, onBack, onExit }: {
  options: Options; selfId: string; adminLevel: AdminLevel; onBack: () => void; onExit: (message?: string) => void;
}) {
  const [items, setItems] = useState<ReportQueueItem[]>();
  const [error, setError] = useState<{ status?: number; code?: string; message: string }>();
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<ReportQueueItem>();

  useEffect(() => {
    let active = true;
    void listOpenReports(options).then((result) => {
      if (active) setItems(result.reports);
    }).catch((failure: unknown) => {
      if (active) {
        setError(failure instanceof ApiError ? failure : { message: r.error });
      if (failure instanceof ApiError && failure.status === 401) onExit(t.expired);
      }
    });
    return () => { active = false; };
  }, [options, retry, onExit]);

  if (selected) {
    return (
      <Detail options={options} selfId={selfId} adminLevel={adminLevel} item={selected} onExit={onExit}
        onBack={() => setSelected(undefined)}
        onDone={() => {
          setItems((current) => current?.filter(({ id }) => id !== selected.id));
          setSelected(undefined);
        }} />
    );
  }
  return (
    <section className="console-overview" aria-labelledby="reports-title">
      <h1 id="reports-title">{r.title}</h1>
      <button type="button" onClick={onBack}>{r.back}</button>
      {items ? (
        items.length === 0 ? <EmptyState message={r.empty} /> : (
          <ul className="console-list">
            {items.map((item) => (
              <li className="console-panel console-row" key={item.id}>
                <span>
                  {targetName(item)}
                  {' · '}
                  {en.reports.reasons[item.reason]}
                  {' · '}
                  {r.reportedAt.replace('{date}', new Date(item.createdAt).toLocaleString())}
                </span>
                <button className="console-primary" type="button" onClick={() => setSelected(item)}>
                  {r.review.replace('{target}', () => targetName(item))}
                </button>
              </li>
            ))}
          </ul>
        )
      ) : <RequestState error={error} loading={r.loading} onExit={onBack} exitLabel={r.back}
        retry={() => { setError(undefined); setRetry((count) => count + 1); }} />}
    </section>
  );
}

function Detail({ options, selfId, adminLevel, item, onBack, onDone, onExit }: {
  options: Options; selfId: string; adminLevel: AdminLevel; item: ReportQueueItem; onBack: () => void; onDone: () => void; onExit: (message?: string) => void;
}) {
  const [mode, setMode] = useState<'action' | 'dismiss'>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [viewing, setViewing] = useState(false);
  const [jobRemoved, setJobRemoved] = useState(false);
  // After a 403 or 409 the decision cannot succeed: hide the form. A 409 also means the row is gone.
  const [closed, setClosed] = useState<'forbidden' | 'gone' | 'actioned'>();
  // The same key retries the same decision. Any change to the decision is a different request.
  const key = useRef(newIdempotencyKey());
  const changed = () => { key.current = newIdempotencyKey(); };

  const text = note.trim();
  const isJob = item.target.type === 'job';

  async function submit() {
    if (!mode || busy) return;
    if ([...text].length > REPORT_NOTE_MAX_LENGTH) return setError(r.noteTooLong);
    setBusy(true);
    setError(undefined);
    try {
      await decideReport(options, item.id, text ? { decision: mode, note: text } : { decision: mode }, key.current);
      if (mode === 'action' && !jobRemoved) setClosed('actioned');
      else onDone();
    } catch (failure) {
      setError(failureText(failure, onExit, r.decisionError));
      if (failure instanceof ApiError && (failure.status === 403 || failure.status === 409)) {
        setClosed(failure.status === 409 ? 'gone' : 'forbidden');
      }
    } finally {
      setBusy(false);
    }
  }

  const leave = () => (closed === 'gone' || closed === 'actioned' ? onDone() : onBack());
  if (viewing && item.target.type === 'user') {
    return <Users options={options} selfId={selfId} adminLevel={adminLevel} initialId={item.target.id}
      backLabel={t.jobs.backToReport} onBack={() => setViewing(false)} onExit={onExit} />;
  }
  if (viewing && item.target.type === 'job') {
    return <JobById options={options} id={item.target.id} title={item.target.title} onExit={onExit}
      onBack={() => setViewing(false)}
      onRemoved={() => {
        if (closed) leave();
        else {
          setJobRemoved(true);
          setViewing(false);
        }
      }} />;
  }
  return (
    <section className="console-overview" aria-labelledby="report-title">
      <h1 id="report-title">{targetName(item)}</h1>
      <button type="button" disabled={busy} onClick={leave}>{r.backToList}</button>
      <div className="console-panel">
        <ul className="console-list">
          <li>{r.reporter.replace('{name}', () => item.reporterFirstName ?? r.unnamed)}</li>
          <li>{r.reason.replace('{reason}', en.reports.reasons[item.reason])}</li>
          <li>{item.details ? r.details.replace('{details}', () => item.details!) : r.noDetails}</li>
          <li>{(isJob ? r.jobId : r.userId).replace('{id}', item.target.id)}</li>
          <li>{r.openForTarget.replace('{kind}', isJob ? r.kindJob : r.kindUser).replace('{count}', String(item.openForTarget))}</li>
        </ul>
        <p>{r.suspendHint}</p>
        <button type="button" disabled={busy} onClick={() => setViewing(true)}>{isJob ? r.viewJob : r.viewUser}</button>
        {jobRemoved && <p role="status">{r.jobRemoved}</p>}
      </div>
      {closed === 'actioned' ? <p role="status">{isJob ? r.actioned : r.actionedUser}</p> : closed === 'forbidden' ? (
        <NotAllowedState message={error ?? r.ownRecord} onExit={leave} exitLabel={r.backToList} />
      ) : closed ? (
        <div className="console-panel">
          <p role="alert">{error}</p>
          <button className="console-primary" type="button" onClick={leave}>{r.backToList}</button>
        </div>
      ) : mode === undefined ? (
        <div className="console-actions">
          <button className="console-primary" type="button" onClick={() => setMode('action')}>{r.action}</button>
          <button type="button" onClick={() => setMode('dismiss')}>{r.dismiss}</button>
        </div>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <label>
            {r.noteLabel}
            <textarea maxLength={REPORT_NOTE_MAX_LENGTH} value={note} onChange={(event) => {
              changed();
              setNote(event.target.value);
            }} />
            <small>{r.noteHint}</small>
          </label>
          {error && <p role="alert">{error}</p>}
          {busy && <LoadingState label={r.deciding} />}
          <div className="console-actions">
            <button className="console-primary" disabled={busy} type="button" onClick={() => void submit()}>
              {error ? t.retry : mode === 'action' ? r.confirmAction : r.confirmDismiss}
            </button>
            <button disabled={busy} type="button" onClick={() => { changed(); setMode(undefined); setError(undefined); }}>{r.cancel}</button>
          </div>
        </form>
      )}
    </section>
  );
}
