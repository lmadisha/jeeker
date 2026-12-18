/** Return the canonical address accepted by the account database. */
export function normaliseEmail(value: unknown): string | null {
  if (typeof value !== 'string' || value.includes('\0')) return null;
  const email = value.trim().toLowerCase();
  // One bare ASCII mailbox: no display name, comment, group or list a mailer could parse into another recipient.
  // ponytail: rejects internationalised addresses; allow them with a punycode step if users need them.
  return email.length <= 254 &&
    /^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email) ? email : null;
}
