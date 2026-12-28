import { en } from '@jeeker/i18n';
import { useEffect, useRef, useState } from 'react';

import { LoadingState, EmptyState, RequestState, requestFailure } from './ScreenState';
import {
  ApiError, decideVerification, getVerificationImage, listVerifications, newIdempotencyKey,
} from '../../../packages/api-client/src';
import { VERIFICATION_REASON_MAX_LENGTH, type VerificationItem } from '../../../packages/shared/src';

const t = en.admin;
const v = t.verifications;

type Options = { baseUrl: string; getToken: () => string };

/** What the staff member is looking at: an ID document, or a certificate with its requirement and category. */
const kindLabel = (item: VerificationItem) => item.kind === 'certificate'
  ? v.kindCertificate.replace('{requirement}', () => item.requirementName ?? '').replace('{category}', () => item.categoryName ?? '')
  : v.kindIdDocument;

/** Maps a failure to staff-facing text, or leaves the console when the session ended. */
function failureText(failure: unknown, onExit: (message?: string) => void, fallback: string) {
  if (!(failure instanceof ApiError)) return fallback;
  if (failure.status === 401) onExit(t.expired);
  // The staff permission was checked first, so a 403 on one item is the conflict-of-interest rule.
  if (failure.status === 403) return v.ownRecord;
  if (failure.status === 409) return v.alreadyDecided;
  return requestFailure(failure, fallback);
}

export function Verifications({ options, onBack, onExit }: {
  options: Options; onBack: () => void; onExit: (message?: string) => void;
}) {
  const [items, setItems] = useState<VerificationItem[]>();
  const [error, setError] = useState<{ status?: number; code?: string; message: string }>();
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<VerificationItem>();

  useEffect(() => {
    let active = true;
    void listVerifications(options).then((result) => {
      if (active) setItems(result.verifications);
    }).catch((failure: unknown) => {
      if (active) {
        setError(failure instanceof ApiError ? failure : { message: v.error });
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
    <section className="console-overview" aria-labelledby="verifications-title">
      <h1 id="verifications-title">{v.title}</h1>
      <button type="button" onClick={onBack}>{v.back}</button>
      {items ? (
        items.length === 0 ? <EmptyState message={v.empty} /> : (
          <ul className="console-list">
            {items.map((item) => (
              <li className="console-panel console-row" key={item.id}>
                <span>
                  {kindLabel(item)}
                  {' · '}
                  {item.firstName ?? v.unnamed}
                  {' · '}
                  {v.submitted.replace('{date}', new Date(item.submittedAt).toLocaleString())}
                </span>
                <button className="console-primary" type="button" onClick={() => setSelected(item)}>
                  {v.review.replace('{name}', () => item.firstName ?? v.unnamed)}
                </button>
              </li>
            ))}
          </ul>
        )
      ) : <RequestState error={error} loading={v.loading} onExit={onBack} exitLabel={v.back}
        retry={() => { setError(undefined); setRetry((count) => count + 1); }} />}
    </section>
  );
}

function Detail({ options, item, onBack, onDone, onExit }: {
  options: Options; item: VerificationItem; onBack: () => void; onDone: () => void; onExit: (message?: string) => void;
}) {
  const certificate = item.kind === 'certificate';
  const [url, setUrl] = useState<string>();
  const [imageError, setImageError] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  // A signed link can expire while the page is open: refetch once on an image error, then show the error.
  const autoReload = useRef(true);
  const [mode, setMode] = useState<'approve' | 'reject'>();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // The same key retries the same decision. Any change to the decision is a different request.
  const key = useRef(newIdempotencyKey());
  const changed = () => { key.current = newIdempotencyKey(); };

  useEffect(() => {
    let active = true;
    void getVerificationImage(options, item.id, item.kind).then((result) => {
      if (active) setUrl(result.url);
    }).catch((failure: unknown) => {
      if (active) setImageError(failureText(failure, onExit, certificate ? v.certificateImageError : v.imageError));
    });
    return () => { active = false; };
  }, [options, item.id, item.kind, certificate, onExit, reload]);

  function reloadImage() {
    setUrl(undefined);
    setImageError(undefined);
    setLoaded(false);
    setReload((n) => n + 1);
  }

  const text = reason.trim();
  const ready = mode === 'approve' || (mode === 'reject' && text !== '' && [...text].length <= VERIFICATION_REASON_MAX_LENGTH);

  async function submit() {
    if (!mode || busy) return;
    if (!ready) return setError(v.reasonRequired);
    setBusy(true);
    setError(undefined);
    try {
      await decideVerification(options, item.id, mode === 'approve' ? { decision: 'approve' } : { decision: 'reject', reason: text }, key.current, item.kind);
      onDone();
    } catch (failure) {
      setError(failureText(failure, onExit, v.decisionError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="console-overview" aria-labelledby="verification-title">
      <h1 id="verification-title">{item.firstName ?? v.unnamed}</h1>
      <p>{kindLabel(item)}</p>
      <button type="button" onClick={onBack}>{v.backToList}</button>
      <div className="console-panel">
        {imageError ? <p role="alert">{imageError}</p> : !loaded && <LoadingState label={certificate ? v.certificateImageLoading : v.imageLoading} rows={1} />}
        {url && <img className="console-image" src={url} alt={certificate ? v.certificateImageAlt : v.imageAlt} hidden={!!imageError}
          onLoad={() => { autoReload.current = true; setLoaded(true); }}
          onError={() => {
            if (autoReload.current) {
              autoReload.current = false;
              reloadImage();
            } else setImageError(certificate ? v.certificateImageError : v.imageError);
          }} />}
        <button type="button" onClick={() => { autoReload.current = true; reloadImage(); }}>{v.reloadImage}</button>
      </div>
      {mode === undefined ? (
        <div className="console-actions">
          <button className="console-primary" type="button" onClick={() => setMode('approve')}>{v.approve}</button>
          <button type="button" onClick={() => setMode('reject')}>{v.reject}</button>
        </div>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          {mode === 'reject' && (
            <label>
              {v.reasonLabel}
              <textarea maxLength={VERIFICATION_REASON_MAX_LENGTH} value={reason} onChange={(event) => {
                changed();
                setReason(event.target.value);
              }} />
              <small>{v.reasonHint}</small>
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          {busy && <LoadingState label={v.deciding} />}
          <div className="console-actions">
            <button className="console-primary" disabled={busy} type="button" onClick={() => void submit()}>
              {error ? t.retry : mode === 'approve' ? v.confirmApprove : v.confirmReject}
            </button>
            <button disabled={busy} type="button" onClick={() => { changed(); setMode(undefined); setError(undefined); }}>{v.cancel}</button>
          </div>
        </form>
      )}
    </section>
  );
}
