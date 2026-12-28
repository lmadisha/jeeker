import en from './en.json';

export { en };
export const SUPPORTED_LANGUAGES = Object.keys(en.settings.languages) as (keyof typeof en.settings.languages)[];

/** One line saying why a recommended job suits the worker (FR-24). AI text is shown as sent, under a Suggested label. */
export function jobReasonText(
  reason:
    | { source: 'ai'; text: string }
    | { source: 'rules'; code: 'near_you'; params: { distance_m: number } }
    | { source: 'rules'; code: 'matches_category'; params: { category: string } },
): string {
  if (reason.source === 'ai') return en.forYou.suggested.replace('{reason}', () => reason.text);
  return reason.code === 'near_you'
    ? en.forYou.nearYou.replace('{distance}', browseDistance(reason.params.distance_m, true))
    : en.forYou.matchesCategory.replace('{category}', () => reason.params.category);
}

/** One line saying why an applicant is ranked where they are (FR-26). AI text is shown as sent, under a Suggested label. */
export function applicantReasonText(
  reason:
    | { source: 'ai'; text: string }
    | { source: 'rules'; code: 'close_by'; params: { distance_m: number } }
    | { source: 'rules'; code: 'well_rated'; params: { rating: number } }
    | { source: 'rules'; code: 'experienced'; params: { count: number } }
    | { source: 'rules'; code: 'new_worker'; params: Record<string, never> },
): string {
  const t = en.applicants;
  if (reason.source === 'ai') return en.forYou.suggested.replace('{reason}', () => reason.text);
  if (reason.code === 'close_by') return t.reasonCloseBy.replace('{distance}', browseDistance(reason.params.distance_m, true));
  if (reason.code === 'well_rated') return t.reasonWellRated.replace('{rating}', String(reason.params.rating));
  if (reason.code === 'experienced') return t.reasonExperienced.replace('{count}', String(reason.params.count));
  return t.reasonNewWorker;
}

export function reviewStars(stars: number) {
  return stars === 1 ? en.bookingReview.oneStar : en.bookingReview.stars.replace('{count}', String(stars));
}

export function reviewPending(name: string | null, date: string) {
  return en.bookingReview.pending
    .replace('{date}', date)
    .replace('{name}', () => name ?? en.bookingReview.otherPerson);
}

/** The user-facing text for an API error `code` (docs/api.md). Unknown codes get a generic message. */
export function errorText(code: string): string {
  return (en.errors as Record<string, string>)[code] ?? en.errors.unknown;
}

/** The message for a code lock or a send limit. Otherwise undefined. */
export function codeLimitText(error: unknown, email = false): string | undefined {
  const { reason, retry_after_seconds: seconds } =
    (error as { details?: { reason?: unknown; retry_after_seconds?: unknown } }).details ?? {};
  if (reason === 'new_pin_required' && typeof seconds === 'number' && Number.isFinite(seconds)) {
    // Rounded up, so the time is never too early. Usually the wait ends on a whole minute, and
    // the answer took a moment to arrive: 5 seconds less keep that minute.
    const end = new Date(Math.ceil((Date.now() + (seconds - 5) * 1000) / 60_000) * 60_000);
    const time = [end.getHours(), end.getMinutes()].map((part) => String(part).padStart(2, '0')).join(':');
    return (email ? en.signIn.emailCodeLocked : en.signIn.pinLocked).replace('{time}', time);
  }
  // Without this the pages that send a code would take the refusal for "a code was sent".
  if (reason === 'too_many_requests') return errorText('rate_limited');
  return reason === 'too_many_codes' || reason === 'sms_paused' ? errorText(reason) : undefined;
}

export function resendWaitText(seconds: number, email = false): string {
  if (seconds <= 60) {
    return (email ? en.signIn.emailCodeResendIn : en.signIn.resendIn).replace('{seconds}', String(seconds));
  }
  return (email ? en.signIn.emailCodeResendInMinutes : en.signIn.resendInMinutes)
    .replace('{minutes}', String(Math.ceil(seconds / 60)));
}

export function offlineRefusalText(kind: 'apply' | 'sendMessage' | 'markDone', code: string, reason?: string) {
  let detail = errorText(code);
  if (kind === 'apply' && code === 'job_not_open') detail = en.browseJobs.notOpen;
  if (kind === 'sendMessage' && code === 'not_found') detail = en.chat.notFound;
  if (kind === 'markDone') {
    if (code === 'not_found') detail = en.bookings.missing;
    if (code === 'invalid_state') detail = reason === 'not_started' ? en.offlineQueue.notStarted : en.bookings.completionChanged;
  }
  return `${en.offlineQueue[kind]} ${detail}`;
}

/** Codes that mean the same on every screen. */
const SHARED_ERRORS = ['network_error', 'unauthenticated', 'permission_denied', 'rate_limited'];

export function myApplicationsErrorText(code: string, fallback: string): string {
  if ([...SHARED_ERRORS, 'already_hired', 'not_pending', 'booking_pending'].includes(code))
    return errorText(code);
  return fallback;
}

export function cancellationQuoteErrorText(code: string): string {
  if (code === 'not_cancellable') return en.cancellationQuote.notCancellable;
  if (code === 'not_found') return en.bookings.missing;
  if (SHARED_ERRORS.includes(code)) return errorText(code);
  return en.cancellationQuote.unavailable;
}

export function cancelBookingErrorText(code: string): string {
  if (code === 'not_cancellable') return en.cancellationQuote.notCancellable;
  if (code === 'not_found') return en.bookings.missing;
  if (SHARED_ERRORS.includes(code)) return errorText(code);
  return en.cancellationQuote.failed;
}

export function bookingCheckoutErrorText(code: string): string {
  if (code === 'not_found') return en.bookings.missing;
  if (code === 'forbidden') return en.bookings.checkoutForbidden;
  if (code === 'invalid_state') return en.bookings.checkoutInvalidState;
  if (code === 'bookings_unavailable') return en.bookings.checkoutUnavailable;
  return errorText(code);
}

/** Distance in whole kilometres, on the browse row, the worker's job detail and, `inText`, inside a reason. */
export function browseDistance(metres: number, inText = false): string {
  // Cards saved on a phone may still hold steps of 100 m.
  const km = Math.round(metres / 1000);
  if (km) return en.browseJobs.kilometres.replace('{distance}', String(km));
  return inText ? en.browseJobs.lessThanOneKilometreInText : en.browseJobs.lessThanOneKilometre;
}

/** The line under a job's title: urgent, start, distance and suburb. Cards saved on a phone may have no suburb. */
export function jobRowDetails({ start, metres, area, urgent }: {
  start: string; metres?: number; area?: string | null; urgent?: boolean;
}): string {
  return [urgent && en.browseJobs.urgent, start, metres !== undefined && browseDistance(metres), area?.trim()]
    .filter(Boolean).join(' · ');
}


export function bookingCompletionErrorText(code: string, reason: unknown, startsAt: string, photo: boolean, count: number) {
  if (code === 'network_error' || code === 'offline_queue_unavailable') return errorText(code);
  if (code === 'not_found') return en.bookings.missing;
  if (code === 'invalid_state') {
    if (reason === 'not_started') return en.bookings.notStarted.replace('{time}', startsAt);
    if (reason === 'photo_limit') return en.bookings.photoLimit.replace('{count}', String(count));
    return en.bookings.completionChanged;
  }
  if (code === 'payload_too_large') return en.details.photoTooLarge;
  if (code === 'unsupported_media_type') return en.details.photoWrongType;
  if (code === 'storage_unavailable') return en.bookings.proofUnavailable;
  if (code === 'permission_denied' || code === 'unauthenticated' || code === 'rate_limited') return errorText(code);
  return photo ? en.details.photoFailed : en.bookings.completionFailed;
}

function formatBookingDuration(minutes: number) {
  return minutes >= 60
    ? new Intl.NumberFormat('en-ZA', { style: 'unit', unit: 'hour' }).format(Math.ceil(minutes / 60))
    : new Intl.NumberFormat('en-ZA', { style: 'unit', unit: 'minute' }).format(minutes);
}

export function bookingReleaseTime(deadline: string, now: number) {
  const minutes = Math.ceil((Date.parse(deadline) - now) / 60_000);
  if (minutes <= 0) return en.bookings.autoReleaseDue;
  return en.bookings.autoReleaseCountdown.replace('{time}', formatBookingDuration(minutes));
}

export function bookingPaymentTime(deadline: string, now: number) {
  const minutes = Math.ceil((Date.parse(deadline) - now) / 60_000);
  return en.bookings.paymentCountdown.replace('{time}', formatBookingDuration(minutes));
}

export function bookingConfirmErrorText(code: string) {
  if (code === 'not_found') return en.bookings.missing;
  if (code === 'invalid_state') return en.bookings.confirmChanged;
  if (SHARED_ERRORS.includes(code)) return errorText(code);
  return en.bookings.confirmFailed;
}

/** Title and body of a notification (S-07). `params.job_title` fills {job}. */
export function notificationText(kind: 'application' | 'hire' | 'payment' | 'message' | 'cancellation' | 'id_document_approved' | 'id_document_rejected' | 'certificate_approved' | 'certificate_rejected' | 'job_released' | 'job_removed',
  params: { job_title?: string } = {}) {
  const { title, body } = en.notifications[kind];
  return { title, body: body.replace('{job}', params.job_title || en.notifications.fallbackJob) };
}

export function disputeErrorText(code: string, field?: unknown) {
  const t = en.dispute;
  if (code === 'not_disputable') return t.unavailable;
  if (code === 'already_disputed') return t.open;
  if (code === 'validation_failed' && field === 'photos') return t.invalidPhotos;
  if (code === 'storage_unavailable') return t.storageUnavailable;
  if (code === 'unsupported_media_type' || code === 'payload_too_large') return t.photoFailed;
  if (code === 'not_found') return en.bookings.missing;
  if (SHARED_ERRORS.includes(code)) return errorText(code);
  return t.error;
}

export function idDocumentErrorText(code: string, uploading: boolean) {
  const t = en.verifyId;
  if (code === 'network_error') return t.offline;
  if (code === 'payload_too_large') return t.tooLarge;
  if (code === 'unsupported_media_type') return t.badImage;
  if (code === 'unauthenticated' || code === 'permission_denied' || code === 'rate_limited') return errorText(code);
  return uploading ? t.uploadFailed : t.loadFailed;
}

export function reportErrorText(code: string) {
  if (code === 'cannot_report_self') return en.reports.cannotReportSelf;
  if (code === 'not_found') return en.reports.missing;
  if ([...SHARED_ERRORS, 'validation_failed'].includes(code))
    return errorText(code);
  return en.reports.failed;
}

export function certificateErrorText(code: string, uploading: boolean) {
  const t = en.certificates;
  if (code === 'network_error') return en.verifyId.offline;
  if (code === 'payload_too_large') return t.tooLarge;
  if (code === 'unsupported_media_type') return en.verifyId.badImage;
  if (code === 'unauthenticated' || code === 'permission_denied' || code === 'rate_limited') return errorText(code);
  return uploading ? t.uploadFailed : t.loadFailed;
}

export function blockErrorText(code: string, action: 'read' | 'save') {
  if (code === 'not_found') return en.blocks.missing;
  if ([...SHARED_ERRORS, 'cannot_block_self'].includes(code))
    return errorText(code);
  return action === 'read' ? en.blocks.readFailed : en.blocks.saveFailed;
}

/** Fill language-file placeholders with the current marketplace settings. */
export function supportFaq(params: Readonly<Record<string, number>>, topic?: string) {
  return en.help.faq.filter((entry) => !topic || ('topic' in entry && entry.topic === topic)).map(({ question, answer }) => ({
    question,
    answer: answer.replace(/\{(\w+)\}/g, (placeholder, name: string) => Object.hasOwn(params, name)
      ? String(params[name]) : placeholder),
  }));
}
