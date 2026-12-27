import { expect, test, vi } from 'vitest';

import { codeLimitText, en, errorText, myApplicationsErrorText, resendWaitText } from '.';

test('errorText maps codes and falls back', () => {
  expect(errorText('invalid_pin')).toBe(en.errors.invalid_pin);
  expect(errorText('nope')).toBe(en.errors.unknown);
});

test('myApplicationsErrorText explains a withdrawal blocked by payment', () => {
  expect(myApplicationsErrorText('booking_pending', 'fallback')).toBe(en.errors.booking_pending);
  expect(myApplicationsErrorText('server_error', 'fallback')).toBe('fallback');
});

test('a code lock shows local 24-hour time, never a minute before the wait ends', () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 27, 14, 22, 1).getTime());
  try {
    const locked = { details: { reason: 'new_pin_required', retry_after_seconds: 480 } };
    expect(codeLimitText(locked)).toBe('Too many wrong PINs. You can ask for a new PIN from 14:30.');
    expect(codeLimitText(locked, true)).toBe('Too many wrong codes. You can ask for a new code from 14:30.');
    // A code sent just before the window ends: its resend wait ends at 14:30:20.
    expect(codeLimitText({ details: { ...locked.details, retry_after_seconds: 499 } }))
      .toBe('Too many wrong PINs. You can ask for a new PIN from 14:31.');
  } finally {
    now.mockRestore();
  }
});

test('resend labels switch from seconds to rounded-up minutes after 60 seconds', () => {
  expect(resendWaitText(42)).toBe('Send a new PIN in 42s');
  expect(resendWaitText(60)).toBe('Send a new PIN in 60s');
  expect(resendWaitText(61)).toBe('Send a new PIN in 2 min');
  expect(resendWaitText(421, true)).toBe('Send a new code in 8 min');
});
