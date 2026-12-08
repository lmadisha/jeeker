/** Parses a real calendar date written YYYY-MM-DD. Returns null for anything else, such as 2001-02-30. */
export function parseIsoDate(input: unknown): { year: number; month: number; day: number } | null {
  const m = typeof input === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(input) : null;
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  const real = d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
  return real && year >= 1900 ? { year, month, day } : null;
}

/** Whole years between a birth date and `today`, on UTC calendar dates. The birthday itself counts as the new age. */
export function ageInYears(born: { year: number; month: number; day: number }, today: Date): number {
  const before =
    today.getUTCMonth() + 1 < born.month || (today.getUTCMonth() + 1 === born.month && today.getUTCDate() < born.day);
  return today.getUTCFullYear() - born.year - (before ? 1 : 0);
}
