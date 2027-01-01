import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { PaymentProvider, TransactionRange } from '@jeeker/payments';
import { can, RECONCILIATION_MAX_DAYS, type ReconciliationStatus } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendError, sendJson } from '../http';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import { compareTransactions, type Difference } from './compare';
import type { ReconciliationRepository } from './reconciliation.repository';

const dayMs = 24 * 60 * 60 * 1000;
const digest = (value: string) => createHash('sha256').update(value).digest();

function utcInstant(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/.exec(value);
  if (!match || value.startsWith('0000')) return undefined;
  const calendarDay = Date.parse(match[1]!);
  if (!Number.isFinite(calendarDay) || new Date(calendarDay).toISOString().slice(0, 10) !== match[1]) return undefined;
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) return undefined;
  const utc = new Date(instant).toISOString();
  return /^\d{4}-/.test(utc) && !utc.startsWith('0000') ? utc : undefined;
}

function requestedPeriod(url: string, now: Date): TransactionRange | undefined {
  const query = new URLSearchParams(url.split('?', 2)[1]);
  const starts = query.getAll('from');
  const ends = query.getAll('to');
  if (!starts.length && !ends.length) {
    const midnight = Date.parse(now.toISOString().slice(0, 10));
    return { from: new Date(midnight - dayMs).toISOString(), to: new Date(midnight).toISOString() };
  }
  if (starts.length !== 1 || ends.length !== 1) return undefined;
  const from = utcInstant(starts[0]!);
  const to = utcInstant(ends[0]!);
  if (!from || !to || to <= from || Date.parse(to) - Date.parse(from) > RECONCILIATION_MAX_DAYS * dayMs) {
    return undefined;
  }
  return { from, to };
}

async function runCheck(
  period: TransactionRange, provider: PaymentProvider, reconciliation: ReconciliationRepository,
) {
  const startedAt = new Date().toISOString();
  let status: ReconciliationStatus = 'failed';
  let checked = 0;
  let differences: Difference[] = [];
  try {
    const [ledger, transactions] = await Promise.all([
      reconciliation.ledgerEntries(period),
      provider.listTransactions(period),
    ]);
    ({ checked, differences } = compareTransactions(ledger, transactions));
    status = differences.length ? 'differences' : 'ok';
  } catch {
    // Provider errors can carry credentials or transaction data.
  }
  const finishedAt = new Date(Math.max(Date.now(), Date.parse(startedAt))).toISOString();
  await reconciliation.replace({ period, startedAt, finishedAt, status, checked, differences });
  // After saving: when that fails too, the line about the failed request is the only one.
  if (status === 'failed') console.error('Could not read records for payment reconciliation');
  return { status, checked, differences: differences.length };
}

export function createReconcileTask(
  secret?: string,
  provider?: PaymentProvider,
  reconciliation?: ReconciliationRepository,
  now: () => number = Date.now,
) {
  const expected = secret ? digest(secret) : undefined;
  const replay = createMutationReplay<Awaited<ReturnType<typeof runCheck>>>(
    (result) => result.status !== 'failed',
  );
  return async function reconcile(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('Cache-Control', 'no-store');
    const token = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? '')?.[1];
    const authenticated = !!expected && !!token && timingSafeEqual(expected, digest(token));
    const allowed = can({ service: 'scheduler', authenticated }, 'tasks.reconcile', {});
    if (!expected) return sendError(response, 503, 'reconciliation_unavailable', 'Payment reconciliation is unavailable.');
    if (!allowed) return sendError(response, 401, 'unauthenticated', 'Scheduler authentication is required.');
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return sendError(response, 405, 'method_not_allowed', 'Use POST for this endpoint.');
    }
    if (!provider || !reconciliation) {
      return sendError(response, 503, 'reconciliation_unavailable', 'Payment reconciliation is unavailable.');
    }
    if (!mutationKey(request)) return invalid(response, 'idempotency_key');
    const period = requestedPeriod(request.url ?? '', new Date(now()));
    if (!period) return invalid(response, 'period');

    await replay(
      request, response, 'scheduler', 'tasks.reconcile',
      () => ({ run: () => runCheck(period, provider, reconciliation) }),
      (result) => sendJson(response, result.status === 'failed' ? 503 : 200, result),
      { requireKey: true, body: period },
    );
  };
}

export function createLatestReconciliationRoute(accounts: AccountService, reconciliation?: ReconciliationRepository) {
  return async function latestReconciliation(request: IncomingMessage, response: ServerResponse) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'admin.ledger.view', {})) {
      return sendError(response, 403, 'forbidden', 'Payment reconciliation is for finance staff only.');
    }
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return sendError(response, 405, 'method_not_allowed', 'Use GET for this endpoint.');
    }
    if (!reconciliation) {
      return sendError(response, 503, 'reconciliation_unavailable', 'Payment reconciliation is unavailable.');
    }
    return sendJson(response, 200, await reconciliation.latest(me.id));
  };
}
