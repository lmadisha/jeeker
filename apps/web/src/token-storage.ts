// The one place the web app keeps the session token.
// Open decision (docs/decisions.md): move to an httpOnly cookie once the API and web share a domain.
const KEY = 'jeeker.session_token';

export function readToken(): string | null {
  try {
    return globalThis.localStorage?.getItem(KEY) ?? null;
  } catch {
    return null; // storage blocked (private mode, policy)
  }
}

export function writeToken(token: string): void {
  try {
    globalThis.localStorage?.setItem(KEY, token);
  } catch {
    // Signed in for this tab only; the next visit asks again.
  }
}

export function clearToken(): void {
  try {
    globalThis.localStorage?.removeItem(KEY);
  } catch {
    // nothing stored
  }
}
