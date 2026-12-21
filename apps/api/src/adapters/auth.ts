/** Resolves seeded development/test credentials only. */
export interface AuthAdapter {
  fixturePhone(token: string): Promise<string | null>;
}

export function bearerToken(authorization: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization ?? '');
  return match?.[1] ?? null;
}
