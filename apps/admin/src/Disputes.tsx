import { en } from '@jeeker/i18n';
import { useEffect, useState, type ReactNode } from 'react';

import { LoadingState, EmptyState, RequestState, NotAllowedState, requestFailure } from './ScreenState';
import {
  ApiError, getAdminDispute, listAdminDisputes, newIdempotencyKey, resolveAdminDispute,
} from '../../../packages/api-client/src';
import {
  disputeAmounts, formatMoney, type AdminDisputeDetail, type AdminDisputeItem, type DisputeResolutionRequest,
} from '../../../packages/shared/src';

const t = en.admin;
const d = t.disputes;
type Options = { baseUrl: string; getToken: () => string };
type Exit = (message?: string) => void;
type Decision = DisputeResolutionRequest['decision'];

function failureText(failure: unknown, onExit: Exit, fallback: string) {
  if (!(failure instanceof ApiError)) return fallback;
  if (failure.status === 401) onExit(t.expired);
  if (failure.status === 403) return d.forbidden;
  if (failure.status === 404) return d.missing;
  if (failure.code === 'already_resolved') return d.alreadyResolved;
  if (failure.code === 'invalid_state') return d.invalidState;
  return requestFailure(failure, fallback);
}

export function dateText(value: string) {
  return new Date(value).toLocaleString();
}

export function Disputes({ options, onBack, onExit }: { options: Options; onBack: () => void; onExit: Exit }) {
  const [disputes, setDisputes] = useState<AdminDisputeItem[]>();
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState<{ status?: number; code?: string; message: string }>();
  const [retry, setRetry] = useState(0);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void listAdminDisputes(options).then(({ disputes }) => {
      if (active) setDisputes(disputes);
    }).catch((failure: unknown) => {
      if (active) {
        setError(failure instanceof ApiError ? failure : { message: d.queueError });
      if (failure instanceof ApiError && failure.status === 401) onExit(t.expired);
      }
    });
    return () => { active = false; };
  }, [options, onExit, retry]);

  if (selected) return <DisputeDetail id={selected} options={options} onExit={onExit}
    onBack={() => setSelected(undefined)}
    onClosed={(wasSaved) => {
      setDisputes((current) => current?.filter(({ id }) => id !== selected));
      setSelected(undefined);
      setSaved(wasSaved);
    }} />;

  return (
    <section className="console-overview console-dispute" aria-labelledby="disputes-title">
      <h1 id="disputes-title">{d.title}</h1>
      <button type="button" onClick={onBack}>{d.back}</button>
      {saved && <p role="status">{d.saved}</p>}
      {disputes ? (
        disputes.length === 0 ? <EmptyState message={d.empty} /> : (
          <ul className="console-list">
            {disputes.map(({ id, title, createdAt }) => (
              <li className="console-panel console-row" key={id}>
                <span>{title} · {d.opened.replace('{date}', dateText(createdAt))}</span>
                <button className="console-primary" type="button" onClick={() => {
                  setSaved(false);
                  setSelected(id);
                }}>{d.review.replace('{title}', () => title)}</button>
              </li>
            ))}
          </ul>
        )
      ) : <RequestState error={error} onExit={onBack} exitLabel={d.back} loading={d.loading} retry={() => { setError(undefined); setRetry(retry + 1); }} />}
    </section>
  );
}

function DisputeDetail({ id, options, onBack, onClosed, onExit }: {
  id: string; options: Options; onBack: () => void; onClosed: (saved: boolean) => void; onExit: Exit;
}) {
  const [dispute, setDispute] = useState<AdminDisputeDetail>();
  const [error, setError] = useState<{ status?: number; code?: string; message: string }>();
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    void getAdminDispute(options, id).then(({ dispute }) => {
      if (active) setDispute(dispute);
    }).catch((failure: unknown) => {
      if (active) {
        setError(failure instanceof ApiError ? failure : { message: d.detailError });
      if (failure instanceof ApiError && failure.status === 401) onExit(t.expired);
      }
    });
    return () => { active = false; };
  }, [options, id, onExit, retry]);

  const heading = dispute?.booking.title ?? d.title;
  return (
    <section className="console-overview console-dispute" aria-labelledby="dispute-title">
      <h1 id="dispute-title">{heading}</h1>
      <div><button type="button" onClick={dispute?.resolution ? () => onClosed(false) : onBack}>{d.backToList}</button></div>
      {dispute ? <>
        <CaseRecord dispute={dispute} />
        {dispute.resolution ? (
          <section className="console-panel">
            <h2>{d.resolved.replace('{decision}', d.decisions[dispute.resolution.decision])}</h2>
            <Amounts amounts={dispute.resolution} currency={dispute.booking.currency} />
          </section>
        ) : <DecisionForm dispute={dispute} options={options} onExit={onExit} onClosed={onClosed} />}
      </> : <RequestState error={error} onExit={onBack} exitLabel={d.back} loading={d.loadingDetail} retry={() => { setError(undefined); setRetry(retry + 1); }} />}
    </section>
  );
}

function CaseRecord({ dispute }: { dispute: AdminDisputeDetail }) {
  const { booking, messages, evidence, ledger } = dispute;
  const b = en.bookings;
  const names = { client: booking.clientFirstName ?? d.unnamed, worker: booking.workerFirstName ?? d.unnamed };
  return <>
    <section className="console-panel">
      <h2>{d.reason}</h2>
      <p className="console-dispute-text">{dispute.reason}</p>
    </section>
    <section className="console-panel">
      <h2>{d.booking}</h2>
      <Facts items={[
        [b.client, names.client], [b.worker, names.worker], [d.status, b.statuses[booking.status]],
        [d.startsAt, dateText(booking.startsAt)],
        ...(booking.fundedAt ? [[d.fundedAt, dateText(booking.fundedAt)] as const] : []),
        ...(booking.markedDoneAt ? [[d.markedDoneAt, dateText(booking.markedDoneAt)] as const] : []),
        [b.price, formatMoney(booking.priceCents, booking.currency)], [b.fee, formatMoney(booking.feeCents, booking.currency)],
      ]} />
    </section>
    <section className="console-panel">
      <h2>{d.evidence}</h2>
      {evidence.length ? <ul className="console-list">
        {evidence.map(({ url }, index) => (
          <li key={index}><a className="console-link" href={url} target="_blank" rel="noreferrer">
            {d.photo.replace('{number}', String(index + 1))}
          </a></li>
        ))}
      </ul> : <p>{d.noEvidence}</p>}
    </section>
    <section className="console-panel">
      <h2>{d.chat}</h2>
      {messages.length ? <ol className="console-list">
        {messages.map(({ id, sender, body, createdAt }) => (
          <li key={id}>
            <strong>{names[sender]} · {b[sender]}</strong>
            {' · '}<time dateTime={createdAt}>{dateText(createdAt)}</time>
            <p className="console-dispute-text">{body}</p>
          </li>
        ))}
      </ol> : <p>{d.noMessages}</p>}
    </section>
    <section className="console-panel">
      <h2>{d.ledger}</h2>
      {ledger.length ? <ol className="console-list">
        {ledger.map(({ id, type, amountCents, currency, createdAt }) => (
          <li className="console-row" key={id}>
            <span>{d.ledgerTypes[type]} · <time dateTime={createdAt}>{dateText(createdAt)}</time></span>
            <strong>{formatMoney(amountCents, currency)}</strong>
          </li>
        ))}
      </ol> : <p>{d.noLedger}</p>}
    </section>
  </>;
}

export function Facts({ items }: { items: ReadonlyArray<readonly [string, ReactNode]> }) {
  return (
    <dl className="console-list">
      {items.map(([label, value]) => <div className="console-row" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

function Amounts({ amounts, currency }: { amounts: NonNullable<ReturnType<typeof disputeAmounts>>; currency: string }) {
  return <Facts items={[
    [d.clientGets, formatMoney(amounts.clientRefundCents, currency)],
    [d.workerGets, formatMoney(amounts.workerPayoutCents, currency)],
    [d.platformGets, formatMoney(amounts.platformFeeCents, currency)],
  ]} />;
}

function DecisionForm({ dispute, options, onClosed, onExit }: {
  dispute: AdminDisputeDetail; options: Options; onClosed: (saved: boolean) => void; onExit: Exit;
}) {
  const { booking } = dispute;
  const [decision, setDecision] = useState<Decision>();
  const [workerCents, setWorkerCents] = useState('');
  const [confirm, setConfirm] = useState<{
    input: DisputeResolutionRequest; key: string; amounts: NonNullable<ReturnType<typeof disputeAmounts>>;
  }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState<'resolved' | 'forbidden'>();
  const amountError = d.workerCentsError.replace('{max}', String(booking.priceCents - 1));

  function review() {
    if (!decision) return;
    const input: DisputeResolutionRequest = decision === 'split'
      ? { decision, workerCents: /^\d+$/.test(workerCents) ? Number(workerCents) : NaN } : { decision };
    const amounts = disputeAmounts(input, booking.priceCents, booking.feeCents);
    if (!amounts) return setError(amountError);
    setError(undefined);
    setConfirm({ input, amounts, key: newIdempotencyKey() });
  }

  async function submit() {
    if (!confirm || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await resolveAdminDispute(options, dispute.id, confirm.input, confirm.key);
      onClosed(true);
    } catch (failure) {
      if (failure instanceof ApiError) {
        if (failure.code === 'already_resolved' || failure.code === 'invalid_state') setClosed('resolved');
        if (failure.status === 403) setClosed('forbidden');
        if (failure.status === 422 && confirm.input.decision === 'split') {
          setConfirm(undefined);
          setError(amountError);
          return;
        }
      }
      setError(failureText(failure, onExit, d.saveError));
    } finally {
      setBusy(false);
    }
  }

  if (closed === 'forbidden') return <NotAllowedState message={error ?? d.forbidden}
    onExit={() => onClosed(false)} exitLabel={d.backToList} />;
  if (closed) return <section className="console-panel">
    <p role="alert">{error}</p>
    <button type="button" onClick={() => onClosed(false)}>{d.backToList}</button>
  </section>;
  if (confirm) return (
    <section className="console-panel console-dispute" aria-labelledby="dispute-confirm-title">
      <h2 id="dispute-confirm-title">{d.confirmTitle.replace('{decision}', d.decisions[confirm.input.decision])}</h2>
      <Amounts amounts={confirm.amounts} currency={booking.currency} />
      {error && <p role="alert">{error}</p>}
      {busy && <LoadingState label={d.saving} />}
      <div className="console-actions">
        <button className="console-primary" type="button" disabled={busy} onClick={() => void submit()}>{error ? t.retry : d.confirm}</button>
        <button type="button" disabled={busy} onClick={() => { setError(undefined); setConfirm(undefined); }}>{d.edit}</button>
      </div>
    </section>
  );

  return (
    <section className="console-panel console-dispute">
      <h2>{d.decision}</h2>
      {decision ? (
        <form onSubmit={(event) => { event.preventDefault(); review(); }}>
          <strong>{d.decisions[decision]}</strong>
          {decision === 'split' && <label>
            {d.workerCents}
            <input inputMode="numeric" value={workerCents} onChange={(event) => setWorkerCents(event.target.value)} />
          </label>}
          {error && <p role="alert">{error}</p>}
          <div className="console-actions">
            <button className="console-primary" type="submit">{d.reviewDecision}</button>
            <button type="button" onClick={() => { setError(undefined); setDecision(undefined); }}>{d.cancel}</button>
          </div>
        </form>
      ) : <>
        <div className="console-actions">
          {(Object.keys(d.decisions) as Decision[]).map((choice) => (
            <button type="button" key={choice} disabled={choice === 'split' && booking.priceCents <= 1}
              onClick={() => setDecision(choice)}>{d.decisions[choice]}</button>
          ))}
        </div>
        {booking.priceCents <= 1 && <p>{d.splitUnavailable}</p>}
      </>}
    </section>
  );
}
