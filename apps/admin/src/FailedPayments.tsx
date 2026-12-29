import { en } from '@jeeker/i18n';
import { useEffect, useRef, useState } from 'react';

import { dateText, Facts } from './Disputes';
import { EmptyState, LoadingState, RequestState, requestFailure } from './ScreenState';
import {
  ApiError, listFailedPayments, newIdempotencyKey, retryFailedPayment, type ClientOptions,
} from '../../../packages/api-client/src';
import { formatMoney, type FailedPayment } from '../../../packages/shared/src';

const t = en.admin;
const p = t.failedPayments;

/** A-11: payments that Jeeker could not send. */
export function FailedPayments({ options, onBack, onExit }: {
  options: ClientOptions;
  onBack: () => void;
  onExit: (message?: string) => void;
}) {
  const [payments, setPayments] = useState<FailedPayment[]>();
  const [error, setError] = useState<{ status?: number; code?: string; message: string }>();
  const [retry, setRetry] = useState(0);
  const [notice, setNotice] = useState<string>();
  const [question, setQuestion] = useState<{ id: string; key: string }>();
  /** The row whose question was open last: "Go back" returns the keyboard to its button. */
  const [asked, setAsked] = useState<string>();
  const [sendError, setSendError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Also stops a second click that comes before the buttons are disabled.
  const sending = useRef(false);

  useEffect(() => {
    let active = true;
    void listFailedPayments(options).then(({ payments }) => {
      if (active) setPayments(payments);
    }).catch((failure: unknown) => {
      if (!active) return;
      setError(failure instanceof ApiError ? failure : { message: p.error });
      if (failure instanceof ApiError && failure.status === 401) onExit(t.expired);
    });
    return () => { active = false; };
  }, [options, onExit, retry]);

  function reload() {
    setPayments(undefined);
    setError(undefined);
    setRetry((count) => count + 1);
  }

  function ask(next?: { id: string; key: string }) {
    setNotice(undefined);
    setSendError(undefined);
    setQuestion(next);
    if (next) setAsked(next.id);
  }

  async function send(payment: FailedPayment, key: string) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setSendError(undefined);
    try {
      const answer = await retryFailedPayment(options, payment.kind, payment.id, key);
      // A 200 without our answer, such as the page of a proxy, confirms nothing.
      if (answer?.queued !== true) return setSendError(p.retryError);
      ask();
      setNotice(p.queued);
      reload();
    } catch (failure) {
      if (!(failure instanceof ApiError)) return setSendError(p.retryError);
      if (failure.status === 401) return onExit(t.expired);
      if (failure.code === 'not_failed' || failure.status === 404) {
        ask();
        setNotice(p.changed);
        return reload();
      }
      setSendError(failure.status === 403 ? p.forbidden : requestFailure(failure, p.retryError));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="console-overview console-dispute" aria-labelledby="failed-payments-title">
      <h1 id="failed-payments-title">{p.title}</h1>
      <button type="button" onClick={onBack}>{p.back}</button>
      {notice && <p role="status">{notice}</p>}
      {!payments ? <RequestState error={error} loading={p.loading} onExit={onBack} exitLabel={p.back} retry={reload} />
        : payments.length === 0
          ? <EmptyState message={p.empty} action={<button type="button" onClick={reload}>{en.screenState.checkAgain}</button>} />
          : (
            <ul className="console-list">
              {payments.map((payment) => {
                const id = `${payment.kind}-${payment.id}`;
                const heading = `failed-payment-${id}`;
                const amount = formatMoney(payment.amountCents, payment.currency);
                return (
                  <li className="console-panel console-dispute" key={id}>
                    <h2 id={heading}>{p.kinds[payment.kind]} · {amount}</h2>
                    <Facts items={[
                      ...(payment.jobTitle ? [[p.job, payment.jobTitle] as const] : []),
                      [p.booking, payment.bookingId ?? p.unknownBooking],
                      ...(payment.kind === 'unmatched_charge' ? [
                        [p.reference, payment.reference] as const,
                        [p.eventId, payment.providerEventId] as const,
                        [p.reason, payment.reason && p.reasons[payment.reason]] as const,
                      ] : []),
                      [p.attempts, payment.attempts],
                      ...(payment.errorCode ? [[p.errorCode, payment.errorCode] as const] : []),
                      [p.failedAt, dateText(payment.failedAt)],
                    ]} />
                    {question?.id === id ? <>
                      <div id={`${heading}-question`}>
                        <p>{(payment.kind === 'payout' ? p.confirmPayout : p.confirmRefund).replace('{amount}', amount)}</p>
                        <p>{p.confirmHint}</p>
                      </div>
                      {sendError && <p role="alert">{sendError}</p>}
                      {busy && <LoadingState label={p.sending} />}
                      <div className="console-actions">
                        <button className="console-primary" type="button" disabled={busy}
                          onClick={() => void send(payment, question.key)}>{p.confirm}</button>
                        <button type="button" disabled={busy} autoFocus aria-describedby={`${heading}-question`}
                          onClick={() => ask()}>{p.cancel}</button>
                      </div>
                    </> : (
                      // While a request runs, its question stays open.
                      <div className="console-actions">
                        <button type="button" disabled={busy} autoFocus={asked === id} aria-describedby={heading}
                          onClick={() => ask({ id, key: newIdempotencyKey() })}>{p.retry}</button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
    </section>
  );
}
