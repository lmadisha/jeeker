/** A provider verifies the phone. Jeeker issues and revokes its own account-bound sessions. */
export interface AuthAdapter {
  /** Sends a one-time PIN to the phone (E.164). Throttling is the route's job. */
  requestPin(phone: string): Promise<void>;
  /** Consumes a valid PIN. Returns false for a wrong, expired or already used PIN. */
  verifyPin(phone: string, pin: string): Promise<boolean>;
  requestEmailPin(email: string): Promise<void>;
  verifyEmailPin(email: string, pin: string): Promise<boolean>;
  /** Fake adapter only: seeded test credentials predate the normal PIN flow. */
  fixturePhone?(token: string): Promise<string | null>;
}

export function bearerToken(authorization: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization ?? '');
  return match?.[1] ?? null;
}
