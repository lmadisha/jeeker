import en from './en.json';

export { en };

/** The user-facing text for an API error `code` (docs/api.md). Unknown codes get a generic message. */
export function errorText(code: string): string {
  return (en.errors as Record<string, string>)[code] ?? en.errors.unknown;
}
