// Constants that rules and screens share (AGENTS.md rule 8). Change a value here only.

/** Digits in a one-time sign-in PIN. */
export const PIN_LENGTH = 6;

/** Seconds a user must wait before asking for another PIN for the same number. */
export const PIN_RESEND_WAIT_SECONDS = 30;

/** Wrong PINs allowed before the pending PIN is dead and a new one must be requested. */
export const MAX_PIN_ATTEMPTS = 5;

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
