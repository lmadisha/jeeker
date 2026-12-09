import type { JobApplicant, JobDetail } from './jobs';

/** The 201 body of POST /v1/applications/{id}/hire. */
export interface HireApplicationResponse {
  booking: {
    id: string;
    status: 'awaiting_payment';
    price_cents: number;
    fee_cents: number;
    total_cents: number;
    currency: JobDetail['currency'];
    expires_at: null;
  };
  checkout_url: string;
}

export type HirePreview = Pick<JobDetail, 'price_cents' | 'currency'> &
  Pick<JobApplicant, 'worker'>;
