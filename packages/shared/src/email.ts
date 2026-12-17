/** Return the canonical address accepted by the account database. */
export function normaliseEmail(value: unknown): string | null {
  if (typeof value !== 'string' || value.includes('\0')) return null;
  const email = value.trim().toLowerCase();
  return [...email].length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/u.test(email) ? email : null;
}
