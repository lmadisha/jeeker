export interface CalendarMonth {
  year: number;
  /** January is 1. */
  month: number;
}

const pad = (part: number) => String(part).padStart(2, '0');

function dateValue(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
}

export function localDateValue(date = new Date()): string {
  return dateValue(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function monthOf(value: string): CalendarMonth {
  return { year: Number(value.slice(0, 4)), month: Number(value.slice(5, 7)) };
}

export function previousMonth({ year, month }: CalendarMonth): CalendarMonth {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

export function nextMonth({ year, month }: CalendarMonth): CalendarMonth {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

/** Work with calendar parts in UTC so a DST transition cannot skip a cell. */
function calendarDate(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
}

export function offsetCalendarDay(value: string, offset: number): string {
  const { year, month } = monthOf(value);
  const date = calendarDate(year, month, Number(value.slice(8, 10)) + offset);
  return dateValue(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Monday-first weeks with empty cells outside the displayed month. */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = (calendarDate(year, month, 1).getUTCDay() + 6) % 7;
  const days = calendarDate(year, month + 1, 0).getUTCDate();
  return Array.from({ length: Math.ceil((first + days) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, column) => {
      const day = week * 7 + column - first + 1;
      return day < 1 || day > days ? null : dateValue(year, month, day);
    }),
  );
}

/** Compare canonical YYYY-MM-DD strings without converting them to instants. */
export function dateInRange(value: string, min?: string, max?: string): boolean {
  return (!min || value >= min) && (!max || value <= max);
}

export function initialCalendarDay(value: string, today: string, min?: string, max?: string): string {
  const day = value || today;
  if (min && day < min) return min;
  if (max && day > max) return max;
  return day;
}

const monthFormat = new Intl.DateTimeFormat('en-ZA', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortDateFormat = new Intl.DateTimeFormat('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const fullDateFormat = new Intl.DateTimeFormat('en-ZA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const weekdayFormat = new Intl.DateTimeFormat('en-ZA', { weekday: 'short', timeZone: 'UTC' });

export const calendarWeekdays = Array.from({ length: 7 }, (_, index) =>
  weekdayFormat.format(calendarDate(2024, 1, index + 1)),
);

export function calendarMonthLabel({ year, month }: CalendarMonth): string {
  return monthFormat.format(calendarDate(year, month, 1));
}

export function calendarDayLabel(value: string, full = false): string {
  const { year, month } = monthOf(value);
  const parts = (full ? fullDateFormat : shortDateFormat).formatToParts(calendarDate(year, month, Number(value.slice(8, 10))));
  // en-ZA writes the day with two digits even when asked for 'numeric'.
  return parts.filter(({ type }) => type !== 'literal')
    .map(({ type, value }) => (type === 'day' ? String(Number(value)) : value)).join(' ');
}

export const halfHourSlots = Array.from({ length: 48 }, (_, index) =>
  `${pad(Math.floor(index / 2))}:${index % 2 ? '30' : '00'}`,
);
