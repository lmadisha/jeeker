import en from './en.json';

export { en };

/** The user-facing text for an API error `code` (docs/api.md). Unknown codes get a generic message. */
export function errorText(code: string): string {
  return (en.errors as Record<string, string>)[code] ?? en.errors.unknown;
}

export function bookingCheckoutErrorText(code: string): string {
  if (code === 'not_found') return en.bookings.missing;
  if (code === 'forbidden') return en.bookings.checkoutForbidden;
  if (code === 'invalid_state') return en.bookings.checkoutInvalidState;
  if (code === 'bookings_unavailable') return en.bookings.checkoutUnavailable;
  return errorText(code);
}

/** Distance shown on both the browse row and the worker's job detail. */
export function browseDistance(metres: number): string {
  return metres < 1000
    ? en.browseJobs.metres.replace('{distance}', String(metres))
    : en.browseJobs.kilometres.replace('{distance}', (metres / 1000).toFixed(1));
}
