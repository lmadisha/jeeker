import { createHmac, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { PaymentProvider } from '@jeeker/payments';
import {
  can,
  parsePayoutAccountInput,
  type PayoutAccountSaved,
  type PayoutAccountStatus,
} from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { readJson, sendDenied, sendError, sendJson } from '../http';
import { createMutationReplay, invalid, mutationKey } from '../mutate';
import type { PayoutAccountRepository } from './payout-account.repository';

type Saved = PayoutAccountSaved | 'provider_unavailable';

export function createPayoutAccountRoute(
  service: AccountService,
  payoutAccounts: PayoutAccountRepository | undefined,
  provider: PaymentProvider | undefined,
) {
  // The replay store keeps the response and a fingerprint of the request. This keyed hash, with a key that
  // exists only in this process, stops the fingerprint being used to guess an account number.
  const fingerprintKey = randomBytes(32);
  const mutate = createMutationReplay<Saved>((result) => result !== 'provider_unavailable');

  return async function payoutAccountRoute(request: IncomingMessage, response: ServerResponse) {
    const me = await signedIn(request, response, { service });
    if (!me) return;
    const write = request.method === 'POST';
    if (!can(me, 'payout_account.manage', { ownerId: me.id })) {
      return sendDenied(response, me, 'Your account may not do this.', {
        permission: 'payout_account.manage',
      });
    }
    if (!write && request.method !== 'GET') {
      response.setHeader('Allow', 'GET, POST');
      return sendError(response, 405, 'method_not_allowed', 'Use GET or POST for this endpoint.');
    }
    if (!payoutAccounts || (write && !provider)) {
      return sendError(
        response,
        503,
        'payout_account_unavailable',
        'Payout accounts are unavailable.',
      );
    }

    if (!write) {
      const found = await payoutAccounts.find(me.id);
      response.setHeader('Cache-Control', 'no-store');
      const body: PayoutAccountStatus = {
        exists: found !== null,
        updatedAt: found?.updatedAt ?? null,
      };
      return sendJson(response, 200, body);
    }

    const key = mutationKey(request);
    if (!key) return invalid(response, 'idempotency_key');
    // Read the body here, so that only the keyed fingerprint goes into the replay store.
    const raw = await readJson(request);
    const parsed = parsePayoutAccountInput(raw);
    if ('field' in parsed) return invalid(response, parsed.field);
    const { input } = parsed;
    const fingerprint = createHmac('sha256', fingerprintKey)
      .update(JSON.stringify(input))
      .digest('hex');

    return mutate(
      request,
      response,
      me.id,
      'save',
      () => ({
        run: async () => {
          let token: string;
          try {
            ({ token } = await provider!.registerPayoutAccount({
              reference: me.id,
              idempotencyKey: `payout-account:${me.id}:${key}`,
              details: input,
            }));
          } catch (error) {
            // The message can quote the details: log a fixed string and the class name only.
            // ponytail: every provider error is a 502. A rejected account (bad details) needs a typed
            // error that maps to 422 when a real adapter lands (docs/decisions.md, 2026-12-12).
            console.error(
              'Payout account registration failed',
              (error as Error)?.constructor?.name,
            );
            return 'provider_unavailable';
          }
          const { updatedAt } = await payoutAccounts.save(me.id, token);
          return { saved: true, updatedAt };
        },
      }),
      (result) => {
        response.setHeader('Cache-Control', 'no-store');
        if (result === 'provider_unavailable') {
          return sendError(
            response,
            502,
            'provider_unavailable',
            'The payment provider is unavailable. Try again shortly.',
          );
        }
        sendJson(response, 200, result);
      },
      { body: fingerprint, requireKey: true },
    );
  };
}
