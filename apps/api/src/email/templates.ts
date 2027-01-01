import en from '../../../../packages/i18n/src/en.json';
import { formatMoney } from '@jeeker/shared';

import { emailLayout, emailPublicUrl } from './layout';

type Job = { jobTitle: string };
type Money = Job & { cents: number; currency: string };
type Params = {
  email_code: { code: string };
  info: { message: string };
  account_deleted: object;
  account_suspended: object;
  account_restored: object;
  google_added: object;
  google_removed: object;
  hired: Job;
  booking_cancelled: Job;
  job_marked_done: Job;
  job_completed: Job;
  payment_received: Money;
  payout_released: Money;
  refund_issued: Money;
  dispute_opened: Job;
  dispute_decided: Job & { outcome: string };
  report_outcome: { outcome: string };
};

export type EmailKind = keyof Params;

const copyByKind: Record<EmailKind, {
  subject: string; preheader: string; heading: string; body: string; cta: string;
}> = en.emails;

export function renderEmail<K extends EmailKind>(kind: K, params: Params[K] & { publicUrl?: string | undefined }) {
  const publicUrl = emailPublicUrl(params.publicUrl);
  const values: Record<string, unknown> = { ...params };
  if ('cents' in params) values.amount = formatMoney(params.cents, params.currency);

  const render = (value: string) => value.replace(/\{(\w+)\}/g, (placeholder, key: string) =>
    Object.hasOwn(values, key) ? String(values[key]) : placeholder);
  const strings = copyByKind[kind];
  const copy = {
    subject: render(strings.subject).replace(/[\r\n]+/g, ' '),
    preheader: render(strings.preheader),
    heading: render(strings.heading),
    body: render(strings.body),
    cta: render(strings.cta),
  };

  return {
    subject: copy.subject,
    html: emailLayout(copy, publicUrl),
    text: [copy.heading, copy.body, copy.cta && publicUrl ? `${copy.cta}: ${publicUrl}` : '', en.appName, publicUrl]
      .filter(Boolean).join('\n\n'),
  };
}
