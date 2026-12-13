import { en } from '@jeeker/i18n';
import { useEffect, useRef, useState } from 'react';

import { LoadingState, EmptyState, RequestState, NotAllowedState } from './ScreenState';
import { ApiError, decideJob, listJobsInReview, newIdempotencyKey } from '../../../packages/api-client/src';
import { formatMoney, JOB_REVIEW_REASON_MAX_LENGTH, type JobReviewItem } from '../../../packages/shared/src';

const t = en.admin;
const j = t.jobs;

type Options = { baseUrl: string; getToken: () => string };

/** Maps a failure to staff-facing text, or leaves the console when the session ended. */
function failureText(failure: unknown, onExit: (message?: string) => void, fallback: string) {
  if (!(failure instanceof ApiError)) return fallback;
  if (failure.status === 401) onExit(t.expired);
  // The staff permission was checked first, so a 403 on one item is the conflict-of-interest rule.
  if (failure.status === 403) return j.ownRecord;
  if (failure.status === 409) return failure.code === 'job_expired' ? j.expired : j.alreadyDecided;
  return failure.status === 0 ? t.offline : fallback;
}

/** A-04: jobs held for review, with release and remove. */
export function Jobs({ options, onBack, onExit }: {
  options: Options; onBack: () => void; onExit: (message?: string) => void;
}) {
  const [items, setItems] = useState<JobReviewItem[]>();
  const [error, setError] = useState<{ status?: number; code?: string; message: string }>();
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<JobReviewItem>();

  useEffect(() => {
    let active = true;
    void listJobsInReview(options).then((result) => {
      if (active) setItems(result.jobs);
    }).catch((failure: unknown) => {
      if (active) {
        setError(failure instanceof ApiError ? failure : { message: j.error });
      if (failure instanceof ApiError && failure.status === 401) onExit(t.expired);
      }
    });
    return () => { active = false; };
  }, [options, retry, onExit]);

  if (selected) {
    return (
      <Detail options={options} item={selected} onExit={onExit}
        onBack={() => setSelected(undefined)}
        onDone={() => {
          setItems((current) => current?.filter(({ id }) => id !== selected.id));
          setSelected(undefined);
        }} />
    );
  }
  return (
    <section className="console-overview" aria-labelledby="jobs-title">
      <h1 id="jobs-title">{j.title}</h1>
      <button type="button" onClick={onBack}>{j.back}</button>
      {items ? (
        items.length === 0 ? <EmptyState message={j.empty} /> : (
          <ul className="console-list">
            {items.map((item) => (
              <li className="console-panel console-row" key={item.id}>
                <span>
                  {item.title}
                  {' · '}
                  {j.posted.replace('{date}', new Date(item.createdAt).toLocaleString())}
                </span>
                <button className="console-primary" type="button" onClick={() => setSelected(item)}>
                  {j.review.replace('{title}', () => item.title)}
                </button>
              </li>
            ))}
          </ul>
        )
      ) : <RequestState error={error} loading={j.loading} onExit={onBack} exitLabel={j.back}
        retry={() => { setError(undefined); setRetry((count) => count + 1); }} />}
    </section>
  );
}

function Detail({ options, item, onBack, onDone, onExit }: {
  options: Options; item: JobReviewItem; onBack: () => void; onDone: () => void; onExit: (message?: string) => void;
}) {
  const [mode, setMode] = useState<'release' | 'remove'>();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // After a 403 or 409 the decision cannot succeed: hide the form. A 409 also means the row is gone.
  const [closed, setClosed] = useState<'forbidden' | 'gone'>();
  // The same key retries the same decision. Any change to the decision is a different request.
  const key = useRef(newIdempotencyKey());
  const changed = () => { key.current = newIdempotencyKey(); };

  const text = reason.trim();
  const ready = mode === 'release' || (mode === 'remove' && text !== '' && [...text].length <= JOB_REVIEW_REASON_MAX_LENGTH);

  async function submit() {
    if (!mode || busy) return;
    if (!ready) return setError(j.reasonRequired);
    setBusy(true);
    setError(undefined);
    try {
      await decideJob(options, item.id, mode === 'release' ? { decision: 'release' } : { decision: 'remove', reason: text }, key.current);
      onDone();
    } catch (failure) {
      setError(failureText(failure, onExit, j.decisionError));
      if (failure instanceof ApiError && (failure.status === 403 || failure.status === 409)) {
        setClosed(failure.status === 409 ? 'gone' : 'forbidden');
      }
    } finally {
      setBusy(false);
    }
  }

  const leave = () => (closed === 'gone' ? onDone() : onBack());
  return (
    <section className="console-overview" aria-labelledby="job-title">
      <h1 id="job-title">{item.title}</h1>
      <button type="button" onClick={leave}>{j.backToList}</button>
      <div className="console-panel">
        <p>{item.description}</p>
        <ul className="console-list">
          <li>{j.client.replace('{name}', () => item.clientFirstName ?? j.unnamed)}</li>
          <li>{j.category.replace('{name}', () => item.categoryName)}</li>
          <li>{j.starts.replace('{date}', new Date(item.startsAt).toLocaleString())}</li>
          <li>{j.pay.replace('{amount}', formatMoney(item.priceCents, item.currency))}</li>
          {item.area && <li>{j.area.replace('{area}', () => item.area!)}</li>}
        </ul>
      </div>
      {closed === 'forbidden' ? <NotAllowedState message={error ?? j.ownRecord} onExit={leave} exitLabel={j.backToList} /> : closed ? (
        <div className="console-panel">
          <p role="alert">{error}</p>
          <button className="console-primary" type="button" onClick={leave}>{j.backToList}</button>
        </div>
      ) : mode === undefined ? (
        <div className="console-actions">
          <button className="console-primary" type="button" onClick={() => setMode('release')}>{j.release}</button>
          <button type="button" onClick={() => setMode('remove')}>{j.remove}</button>
        </div>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          {mode === 'remove' && (
            <label>
              {j.reasonLabel}
              <textarea maxLength={JOB_REVIEW_REASON_MAX_LENGTH} value={reason} onChange={(event) => {
                changed();
                setReason(event.target.value);
              }} />
              <small>{j.reasonHint}</small>
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          {busy && <LoadingState label={j.deciding} />}
          <div className="console-actions">
            <button className="console-primary" disabled={busy} type="button" onClick={() => void submit()}>
              {error ? t.retry : mode === 'release' ? j.confirmRelease : j.confirmRemove}
            </button>
            <button disabled={busy} type="button" onClick={() => { changed(); setMode(undefined); setError(undefined); }}>{j.cancel}</button>
          </div>
        </form>
      )}
    </section>
  );
}
