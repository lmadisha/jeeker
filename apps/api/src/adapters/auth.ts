/**
 * Turns phone + PIN into a session, and a request's bearer token into the signed-in phone number, which
 * UserRepository.findByPhone maps to the users.id uuid. The provider is not chosen yet (#61); the
 * identities table that replaces the phone as the key is #165.
 */
export interface AuthAdapter {
  /** Returns the phone (E.164), or null when the token is missing, invalid or expired. */
  authenticate(token: string): Promise<string | null>;
  /** Sends a one-time PIN to the phone (E.164). Throttling is the route's job. */
  requestPin(phone: string): Promise<void>;
  /** Returns a session token for the phone, or null when the PIN is wrong or expired. */
  verifyPin(phone: string, pin: string): Promise<{ token: string } | null>;
}

export function bearerToken(authorization: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization ?? '');
  return match?.[1] ?? null;
}
