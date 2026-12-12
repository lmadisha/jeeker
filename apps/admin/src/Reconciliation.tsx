import { en } from '@jeeker/i18n';
import { useEffect, useState } from 'react';

import { ApiError, getLatestReconciliation, type ClientOptions } from '../../../packages/api-client/src';
import { formatMoney, type LatestReconciliationResponse } from '../../../packages/shared/src';

const t = en.admin;
const p = t.reconciliation;
const amountText = (cents: number | null, currency: string) =>
  cents === null ? p.missingAmount : formatMoney(cents, currency);

export function Reconciliation({ options, onBack, onExit }: {
  options: ClientOptions;
  onBack: () => void;
  onExit: (message?: string) => void;
}) {
  const [latest, setLatest] = useState<LatestReconciliationResponse>();
  const [error, setError] = useState<string>();
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    void getLatestReconciliation(options).then((result) => {
      if (active) setLatest(result);
    }).catch((failure: unknown) => {
      if (!active) return;
      const status = failure instanceof ApiError ? failure.status : undefined;
      if (status === 401) onExit(t.expired);
      else setError(status === 0 ? t.offline : status === 403 ? p.forbidden : p.error);
    });
    return () => { active = false; };
  }, [options, onExit, retry]);

  return (
    <section className="console-overview console-reconciliation" aria-labelledby="payment-alerts-title">
      <h1 id="payment-alerts-title">{p.title}</h1>
      <button type="button" onClick={onBack}>{p.back}</button>
      {error ? (
        <div className="console-panel">
          <p role="alert">{error}</p>
          <button type="button" onClick={() => {
            setError(undefined);
            setRetry((count) => count + 1);
          }}>{t.retry}</button>
        </div>
      ) : latest ? <Results latest={latest} /> : <p role="status">{p.loading}</p>}
    </section>
  );
}

function Results({ latest: { run, differences } }: { latest: LatestReconciliationResponse }) {
  if (!run) return <p role="status">{p.noRun}</p>;
  return (
    <>
      <dl>
        <dt>{p.periodStart}</dt>
        <dd><time dateTime={run.periodFrom}>{run.periodFrom}</time></dd>
        <dt>{p.periodEnd}</dt>
        <dd><time dateTime={run.periodTo}>{run.periodTo}</time></dd>
      </dl>
      {run.status === 'failed' ? <p role="alert">{p.failed}</p>
        : differences.length === 0 ? <p role="status">{p.empty}</p>
        : (
          <ul className="console-list">
            {differences.map((difference) => (
              <li className="console-panel" key={difference.id}>
                <h2>{p.kinds[difference.kind]}</h2>
                <dl>
                  <dt>{p.reference}</dt>
                  <dd>{difference.reference}</dd>
                  <dt>{p.ledgerAmount}</dt>
                  <dd>{amountText(difference.ledgerCents, difference.currency)}</dd>
                  <dt>{p.providerAmount}</dt>
                  <dd>{amountText(difference.providerCents, difference.currency)}</dd>
                </dl>
              </li>
            ))}
          </ul>
        )}
    </>
  );
}
