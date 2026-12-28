// Constants that rules and screens share (AGENTS.md rule 8). Change a value here only.

import type { BookingStatus } from './bookings';

/** Digits in a one-time sign-in PIN. */
export const PIN_LENGTH = 6;

/** Seconds a user must wait before asking for another PIN for the same number. */
export const PIN_RESEND_WAIT_SECONDS = 30;

/** Length of the fixed window the two code limits below count in. */
export const CODE_LIMIT_WINDOW_SECONDS = 3600;

/** Code requests one internet connection may make per window, across SMS, WhatsApp and email. */
export const CODES_PER_VISITOR = 10;

/** SMS codes Jeeker sends per window in total. WhatsApp and email are not counted. */
export const SMS_CODES_TOTAL = 200;

/** Wrong PINs allowed before the pending PIN is dead and a new one must be requested. */
export const MAX_PIN_ATTEMPTS = 5;

export const REPLAY_TTL_MS = 24 * 60 * 60 * 1000;
export const REPLAY_MAX_ENTRIES = 10_000;

export const RECONCILIATION_MAX_DAYS = 7;

/** International phone format: + then 8 to 15 digits, first digit not 0. */
export const E164_PATTERN = /^\+[1-9]\d{7,14}$/;

/** Drops the spaces, dashes and brackets people type in a phone number. */
export function normalizePhone(input: string): string {
  return input.replace(/[\s\-().]/g, '');
}

/**
 * Youngest age that may register, in whole years. PROVISIONAL (owner decision 2026-12-08):
 * open until issue #57 confirms it. Change it here only.
 */
export const MIN_AGE_YEARS = 18;

/** Longest first name or surname, after trimming. */
export const MAX_NAME_LENGTH = 60;

export const PUSH_TEST_COOLDOWN_SECONDS = 60;
/** Changes one account may send a minute: eight photos in a row are about 10 requests, a very fast chat about 30. */
export const ACCOUNT_WRITES_PER_MINUTE = 120;
export const PUSH_TOKEN_MAX_LENGTH = 200;
export const EXPO_PUSH_BATCH_SIZE = 100;
export const EXPO_PUSH_TIMEOUT_MS = 10_000;

export interface DeviceRegistration {
  token: string;
  platform: 'android' | 'ios';
}

export const PROFILE_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
export const PROFILE_PHOTO_READ_TTL_SECONDS = 10 * 60;
export const PROFILE_PHOTO_MAX_SIDE = 1024;
export const PROFILE_PHOTO_JPEG_QUALITY = 0.8;
export const ID_DOCUMENT_MAX_BYTES = PROFILE_PHOTO_MAX_BYTES;
export const ID_DOCUMENT_MAX_SIDE = 2048;
/** How long a staff link to view an ID document image stays valid. */
export const VERIFICATION_IMAGE_LINK_SECONDS = 300;
export const VERIFICATION_REASON_MAX_LENGTH = 500;
export const JOB_REVIEW_REASON_MAX_LENGTH = 500;
export const REPORT_NOTE_MAX_LENGTH = 500;
export const AUDIT_LOG_PAGE_SIZE = 50;
export const CATEGORY_NAME_MIN_LENGTH = 2;
export const CATEGORY_NAME_MAX_LENGTH = 60;
export const REQUIREMENT_NAME_MAX_LENGTH = 80;

/** A-07 user search: shortest name prefix, most rows, longest suspension reason. */
export const USER_SEARCH_MIN_CHARS = 2;
export const USER_SEARCH_LIMIT = 20;
export const SUSPEND_REASON_MAX_LENGTH = 500;

export const OFFERING_PHOTO_MAX_BYTES = PROFILE_PHOTO_MAX_BYTES;
export const OFFERING_CLIP_MAX_BYTES = 12 * 1024 * 1024;
export const OFFERING_MEDIA_MAX_ITEMS = 8;
export const OFFERING_CLIP_MAX_SECONDS = 30;
export const OFFERING_PHOTO_MAX_SIDE = 1600;
export const OFFERING_PHOTO_JPEG_QUALITY = 0.7;

/** The client's fee on top of the job price, in basis points (1500 = 15%). Change it here only. */
export const FEE_RATE_BPS = 1500;
// Keep in sync with money_config.payment_window_minutes.
export const PAYMENT_WINDOW_MINUTES = 30;
export const REVIEW_WINDOW_DAYS = 14;
export const REVIEW_COMMENT_MAX_CHARS = 500;
export const PROFILE_RECENT_REVIEW_LIMIT = 3;

export const AUTO_RELEASE_HOURS = 48;
export const PAYOUT_SWEEP_SECONDS = 60;
export const PAYOUT_MAX_ATTEMPTS = 8;
export const PROOF_PHOTO_MAX_COUNT = 5;
export const DISPUTE_REASON_MIN_CHARS = 10;
export const DISPUTE_REASON_MAX_CHARS = 1000;
export const DISPUTE_PHOTO_MAX_COUNT = 5;

/** Booking statuses that share contact when a funding timestamp exists. */
export const BOOKING_PRIVATE_DETAIL_STATUSES: readonly BookingStatus[] = ['funded', 'marked_done', 'completed', 'disputed'];

export const PAYMENT_WAIT = { pollMs: 3000, timeoutMs: 300000 } as const;

/** The only currency jobs are posted in for now. */
export const JOB_CURRENCY = 'ZAR';
/** Largest hourly-style rate a worker may set on an offering, in cents (R1 000 000). */
export const OFFERING_MAX_RATE_CENTS = 100_000_000;
/** Furthest a worker may say they will travel from their base, in km. */
export const OFFERING_MAX_DISTANCE_KM = 100;
export const OPEN_JOBS_DEFAULT_LIMIT = 20;
export const OPEN_JOBS_MAX_LIMIT = 100;
export const OPEN_JOBS_MAX_QUERY_LENGTH = 100;
export const OPEN_JOBS_MAX_DISTANCE_KM = 100;
export const OPEN_JOBS_DISTANCE_CHOICES_KM = [5, 10, 25, 50] as const;
export const OPEN_JOBS_MAX_MIN_PRICE_CENTS = 2_147_483_647;
export const URGENT_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Seconds before an applicant rejection is sent. */
export const REJECT_UNDO_SECONDS = 5;

/** Longest job title, description and address, after trimming. */
export const MAX_APPLICATION_NOTE_LENGTH = 500;

export const MAX_JOB_TITLE_LENGTH = 100;
export const MAX_JOB_DESCRIPTION_LENGTH = 2000;
export const MAX_JOB_ADDRESS_LENGTH = 200;
export const MAX_JOB_AREA_LENGTH = 80;

/** Technical ceiling on a job price in cents, so price times the fee rate stays a safe integer. */
export const MAX_JOB_PRICE_CENTS = 100_000_000_000;

/** UI ceiling for the job workers stepper, matching PostgreSQL's signed integer range. */
export const JOB_WORKERS_STEPPER_MAX = 2_147_483_647;

/** Cancellation policy (docs/cancellation-policy.md). Refund percentages apply to everything the client paid. */
export const CANCELLATION = {
  /** Full refund within this many minutes of paying. */
  graceMinutes: 10,
  /** Full refund when cancelled more than this many hours before the start. */
  fullRefundHours: 24,
  /** Refund percent between fullRefundHours and lateHours before the start. */
  partialRefundPercent: 75,
  /** Hours before the start at which the late refund applies. */
  lateHours: 2,
  /** Refund percent under lateHours before the start, or when the client is not there. */
  lateRefundPercent: 50,
} as const;

/** Fills a cancellation summary template's {placeholders} from CANCELLATION. */
export function cancellationSummary(template: string): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in CANCELLATION ? String(CANCELLATION[key as keyof typeof CANCELLATION]) : match,
  );
}

/** Applicant and job matching (docs/pseudocode.md "AI matching"). Starting weights, to tune once real hires exist. Change them here only. */
export const MATCH_WEIGHTS = {
  closeness: 0.35,
  rating: 0.3,
  experience: 0.2,
  reliability: 0.15,
} as const;
/** Rating (out of 5) used for a new worker when the category has no rated offerings. */
export const MATCH_DEFAULT_RATING = 4;
/** Completed jobs scale at which experience reaches about 63% of its maximum. */
export const MATCH_EXPERIENCE_SCALE = 3;
/** Weekdays are read in this time zone. */
export const MATCH_TIME_ZONE = 'Africa/Johannesburg';
/** A newcomer (no completed jobs) is kept inside the first this many pending applicants. */
export const MATCH_NEWCOMER_WINDOW = 5;
/** Maximum jobs in the worker recommendations feed. */
export const RECOMMENDATIONS_LIMIT = 20;
/** Only this many top recommended jobs are sent to the AI for a reason. */
export const AI_REASON_JOBS = 5;
/** Only this many top-ranked applicants on a job are sent to the AI for a reason. */
export const AI_REASON_APPLICANTS = 10;
/** The AI reason call is abandoned after this long and the rules reasons are used. */
export const AI_REASON_TIMEOUT_MS = 2000;
/** An AI reason longer than this is discarded. */
export const AI_REASON_MAX_CHARS = 120;
/** Per-user ceilings in a fixed one-hour window. */
export const AI_LIMIT_WINDOW_MS = 60 * 60 * 1000;
export const AI_DRAFT_LIMIT = 10;
export const AI_REASONS_LIMIT = 60;
/** A recommended job this close (metres) is explained as near the worker. */
export const REASON_NEAR_M = 5000;
/** An applicant with at least this rating is explained as well rated. */
export const REASON_WELL_RATED = 4;

export const MY_APPLICATIONS_LIMIT = 100;
export const APPLICATION_STATUSES = ['pending', 'hired', 'rejected', 'withdrawn', 'closed'] as const;

export const CHAT_POLL_SECONDS = 3;
export const CHAT_LIST_POLL_SECONDS = 15;
export const CHAT_MESSAGE_MAX_CHARS = 2000;
export const CHAT_THREADS_LIMIT = 50;
export const CHAT_MESSAGES_LIMIT = 100;

export const NOTIFICATIONS_POLL_SECONDS = 30;
export const NOTIFICATIONS_PAGE_SIZE = 30;
/** Most ids one "mark as read" request may carry. */
export const NOTIFICATIONS_MARK_MAX_IDS = 100;

export const REPORT_DETAILS_MAX_CHARS = 500;
export const REPORT_REASONS = [
  'harassment', 'scam_or_fraud', 'unsafe', 'inappropriate_content', 'no_show', 'other',
] as const;

/** Limits for the W-14 payout account fields. */
export const PAYOUT_ACCOUNT_HOLDER_LENGTH = { min: 2, max: 100 } as const;
export const PAYOUT_BANK_CODE_PATTERN = /^\d{3,10}$/;
export const PAYOUT_ACCOUNT_NUMBER_PATTERN = /^\d{6,16}$/;

export const SUPPORT_MESSAGE_MAX_LENGTH = 2000;
