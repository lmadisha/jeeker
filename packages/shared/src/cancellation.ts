import { CANCELLATION } from './constants';

export type CancellationBand = 'worker' | 'grace' | 'full' | 'partial' | 'late';

export interface CancellationQuote {
  band: CancellationBand;
  refund_cents: number;
  worker_cents: number;
  platform_cents: number;
}

interface CancellationInput {
  by: 'client' | 'worker';
  /** All timestamps are Unix milliseconds. */
  now: number;
  startsAt: number;
  fundedAt: number;
  priceCents: number;
  feeCents: number;
}

function cancellationBand({ by, now, startsAt, fundedAt }: CancellationInput): CancellationBand {
  if (by === 'worker') return 'worker';
  if (now - fundedAt <= CANCELLATION.graceMinutes * 60_000) return 'grace';
  const notice = startsAt - now;
  if (notice > CANCELLATION.fullRefundHours * 3_600_000) return 'full';
  if (notice > CANCELLATION.lateHours * 3_600_000) return 'partial';
  return 'late';
}

export function cancellationQuote(input: CancellationInput): CancellationQuote {
  const band = cancellationBand(input);
  const percentKept = band === 'partial' ? 100 - CANCELLATION.partialRefundPercent
    : band === 'late' ? 100 - CANCELLATION.lateRefundPercent : 0;
  const share = (cents: number) => Number((BigInt(cents) * BigInt(percentKept) + 50n) / 100n);
  const worker_cents = share(input.priceCents);
  const platform_cents = share(input.feeCents);
  return {
    band,
    refund_cents: input.priceCents + input.feeCents - worker_cents - platform_cents,
    worker_cents,
    platform_cents,
  };
}
