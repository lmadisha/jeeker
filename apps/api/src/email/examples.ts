import { renderEmail } from './templates';

export function emailExamples(publicUrl: string) {
  const job = { jobTitle: 'Garden tidy-up', publicUrl };
  const money = { ...job, cents: 125_050, currency: 'ZAR' };
  return {
    email_code: renderEmail('email_code', { code: '123456', publicUrl }),
    info: renderEmail('info', { message: 'Your profile is ready to share.', publicUrl }),
    account_deleted: renderEmail('account_deleted', { publicUrl }),
    account_suspended: renderEmail('account_suspended', { publicUrl }),
    account_restored: renderEmail('account_restored', { publicUrl }),
    google_added: renderEmail('google_added', { publicUrl }),
    google_removed: renderEmail('google_removed', { publicUrl }),
    hired: renderEmail('hired', job),
    booking_cancelled: renderEmail('booking_cancelled', job),
    job_marked_done: renderEmail('job_marked_done', job),
    job_completed: renderEmail('job_completed', job),
    payment_received: renderEmail('payment_received', money),
    payout_released: renderEmail('payout_released', money),
    refund_issued: renderEmail('refund_issued', money),
    dispute_opened: renderEmail('dispute_opened', job),
    dispute_decided: renderEmail('dispute_decided', { ...job, outcome: 'A refund was approved.' }),
    report_outcome: renderEmail('report_outcome', { outcome: 'We reviewed your report and took action.', publicUrl }),
  } satisfies Record<import('./templates').EmailKind, ReturnType<typeof renderEmail>>;
}
