import {
  PAYOUT_ACCOUNT_HOLDER_LENGTH,
  PAYOUT_ACCOUNT_NUMBER_PATTERN,
  PAYOUT_BANK_CODE_PATTERN,
} from './constants';

/** Bank details as a worker types them (W-14). They go to the payment provider and are never stored. */
export const PAYOUT_ACCOUNT_TYPES = ['cheque', 'savings'] as const;
export type PayoutAccountType = (typeof PAYOUT_ACCOUNT_TYPES)[number];

export interface PayoutAccountInput {
  accountHolder: string;
  bankCode: string;
  accountNumber: string;
  accountType: PayoutAccountType;
}

/** POST /v1/me/payout-account response. */
export interface PayoutAccountSaved {
  saved: true;
  updatedAt: string;
}
/** GET /v1/me/payout-account response. Never the provider token. */
export interface PayoutAccountStatus {
  exists: boolean;
  updatedAt: string | null;
}

/** The first invalid field, by name only: a message must never echo a value. */
export function parsePayoutAccountInput(
  body: unknown,
): { input: PayoutAccountInput } | { field: string } {
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const holder = typeof b.accountHolder === 'string' ? b.accountHolder.trim() : '';
  if (
    holder.length < PAYOUT_ACCOUNT_HOLDER_LENGTH.min ||
    holder.length > PAYOUT_ACCOUNT_HOLDER_LENGTH.max
  )
    return { field: 'accountHolder' };
  if (typeof b.bankCode !== 'string' || !PAYOUT_BANK_CODE_PATTERN.test(b.bankCode))
    return { field: 'bankCode' };
  if (typeof b.accountNumber !== 'string' || !PAYOUT_ACCOUNT_NUMBER_PATTERN.test(b.accountNumber))
    return { field: 'accountNumber' };
  const type = PAYOUT_ACCOUNT_TYPES.find((value) => value === b.accountType);
  if (!type) return { field: 'accountType' };
  return {
    input: {
      accountHolder: holder,
      bankCode: b.bankCode,
      accountNumber: b.accountNumber,
      accountType: type,
    },
  };
}
