/** Turns a request's bearer token into a user id. The sign-in provider is not chosen yet (#61). */
export interface AuthAdapter {
  /** Returns the user id, or null when the token is missing, invalid or expired. */
  authenticate(token: string): Promise<string | null>;
}

export function bearerToken(authorization: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization ?? '');
  return match?.[1] ?? null;
}
