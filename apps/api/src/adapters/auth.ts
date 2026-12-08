/** Turns phone + PIN into a session, and a request's bearer token into a user id. The provider is not chosen yet (#61). */
export interface AuthAdapter {
  /** Returns the user id, or null when the token is missing, invalid or expired. */
  authenticate(token: string): Promise<string | null>;
  /** Sends a one-time PIN to the phone (E.164). Throttling is the route's job. */
  requestPin(phone: string): Promise<void>;
  /** Returns the provider's user id and a session token, or null when the PIN is wrong or expired. */
  verifyPin(phone: string, pin: string): Promise<{ providerUserId: string; token: string } | null>;
}

export function bearerToken(authorization: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization ?? '');
  return match?.[1] ?? null;
}
