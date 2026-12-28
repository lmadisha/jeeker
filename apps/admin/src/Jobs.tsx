import { en } from '@jeeker/i18n';
import { useEffect, useRef, useState } from 'react';

import { LoadingState, EmptyState, RequestState, NotAllowedState, requestFailure } from './ScreenState';
import { ApiError, decideJob, getJobForReview, listJobsInReview, newIdempotencyKey } from '../../../packages/api-client/src';
import { formatMoney, JOB_REVIEW_REASON_MAX_LENGTH, type JobReviewDetail, type JobReviewItem } from '../../../packages/shared/src';

const t = en.admin;
const j = t.jobs;

type Options = { baseUrl: string; getToken: () => string };

/** Maps a failure to staff-facing text, or leaves the console when the session ended. */
function failureText(failure: unknown, onExit: (message?: string) => void, fallback: string) {
  if (!(failure instanceof ApiError)) return fallback;
  if (failure.status === 401) onExit(t.expired);
  // The staff permission was checked first, so a 403 on one item is the conflict-of-interest rule.
  if (failure.status === 403) return j.ownRecord;
  if (failure.status === 409) {
    if (failure.code === 'job_not_open') return j.notRemovable;
    return failure.code === 'job_expired' ? j.expired : j.alreadyDecided;
  }
  return requestFailure(failure, fallback);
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

/** A-04: one job in any status, opened from a report about it. `title` is shown until the job has loaded. */
export function JobById({ options, id, title, onBack, onRemoved, onExit }: {
  options: Options; id: string; title: string; onBack: () => void; onRemoved: () => void; onExit: (message?: string) => void;
}) {
  const [item, setItem] = useState<JobReviewDetail>();
  const [error, setError] = useState<{ status?: number; message: string }>();
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    void getJobForReview(options, id).then(({ job }) => {
      if (active) setItem(job);
    }).catch((failure: unknown) => {
      if (!active) return;
      if (failure instanceof ApiError) {
        if (failure.status === 401) onExit(t.expired);
        setError(failure.status === 403 ? { status: 403, message: j.ownRecord } : failure);
      } else {
        setError({ message: j.errorOne });
      }
    });
    return () => { active = false; };
  }, [options, id, retry, onExit]);

  if (item) {
    return <Detail options={options} item={item} onExit={onExit} onBack={onBack} backLabel={j.backToReport}
      onDone={(outcome) => { if (outcome === 'remove') onRemoved(); else onBack(); }} />;
  }
  return (
    <section className="console-overview" aria-labelledby="job-title">
      <h1 id="job-title">{title}</h1>
      <button type="button" onClick={onBack}>{j.backToReport}</button>
      <RequestState error={error} loading={j.loadingOne}
        retry={() => { setError(undefined); setRetry((count) => count + 1); }} />
    </section>
  );
}

function Detail({ options, item, onBack, onDone, onExit, backLabel = j.backToList }: {
  options: Options; item: JobReviewItem & Partial<Pick<JobReviewDetail, 'status' | 'hasLiveBooking'>>;
  onBack: () => void; onDone: (outcome: 'release' | 'remove' | 'gone') => void;
  onExit: (message?: string) => void; backLabel?: string;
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
  const held = item.status === undefined || item.status === 'in_review';
  const open = item.status === 'open';

  async function submit() {
    if (!mode || busy) return;
    if (!ready) return setError(j.reasonRequired);
    setBusy(true);
    setError(undefined);
    try {
      await decideJob(options, item.id, mode === 'release' ? { decision: 'release' } : {
        decision: 'remove', reason: text, ...(open ? { expectedStatus: 'open' } : {}),
      }, key.current);
      onDone(mode);
    } catch (failure) {
      setError(failureText(failure, onExit, j.decisionError));
      if (failure instanceof ApiError && (failure.status === 403 || failure.status === 409)) {
        setClosed(failure.status === 409 ? 'gone' : 'forbidden');
      }
    } finally {
      setBusy(false);
    }
  }

  const leave = () => (closed === 'gone' ? onDone('gone') : onBack());
  return (
    <section className="console-overview" aria-labelledby="job-title">
      <h1 id="job-title">{item.title}</h1>
      <button type="button" onClick={leave} disabled={busy && item.status !== undefined}>{backLabel}</button>
      <div className="console-panel">
        <p>{item.description}</p>
        <ul className="console-list">
          <li>{j.client.replace('{name}', () => item.clientFirstName ?? j.unnamed)}</li>
          <li>{j.category.replace('{name}', () => item.categoryName)}</li>
          <li>{j.starts.replace('{date}', new Date(item.startsAt).toLocaleString())}</li>
          <li>{j.pay.replace('{amount}', formatMoney(item.priceCents, item.currency))}</li>
          {item.area && <li>{j.area.replace('{area}', () => item.area!)}</li>}
          {item.status && <li>{j.status.replace('{status}', en.myJobs.statuses[item.status])}</li>}
        </ul>
      </div>
      {closed === 'forbidden' ? <NotAllowedState message={error ?? j.ownRecord} onExit={leave} exitLabel={backLabel} /> : closed ? (
        <div className="console-panel">
          <p role="alert">{error}</p>
          <button className="console-primary" type="button" onClick={leave}>{backLabel}</button>
        </div>
      ) : open && item.hasLiveBooking ? (
        <p>{j.liveBooking}</p>
      ) : mode === undefined ? (
        (held || open) && <div className="console-actions">
          {held && <button className="console-primary" type="button" onClick={() => setMode('release')}>{j.release}</button>}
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
