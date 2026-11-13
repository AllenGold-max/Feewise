/** A business date as `YYYY-MM-DD`, always meaning a day in Africa/Lagos. */
export type LocalDate = string & { readonly __brand: 'LocalDate' };

export const SCHOOL_TIMEZONE = 'Africa/Lagos';

// West Africa Time is UTC+1 all year (no daylight saving), so a fixed offset is exact.
const LAGOS_OFFSET_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function isLocalDate(value: string): value is LocalDate {
  const parts = splitDate(value);
  if (!parts) return false;
  const { year, month, day } = parts;
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

export function asLocalDate(value: string): LocalDate {
  if (!isLocalDate(value)) throw new RangeError('Expected a date in YYYY-MM-DD form');
  return value;
}

/** The Lagos calendar date of an instant. */
export function lagosDateOf(instant: Date): LocalDate {
  return new Date(instant.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 10) as LocalDate;
}

/** A Lagos wall-clock date and time ("HH:MM:SS") as an ISO instant in UTC, e.g. for a bank's transaction time. */
export function lagosDateTimeToIso(date: LocalDate, time: string): string {
  if (!/^\d{2}:\d{2}:\d{2}$/.test(time)) throw new RangeError('Expected a time in HH:MM:SS form');
  return new Date(`${date}T${time}+01:00`).toISOString();
}

/** Today in Lagos. The only place in the codebase allowed to read the clock for "today". */
export function lagosToday(now: Date = new Date()): LocalDate {
  return lagosDateOf(now);
}

export function addDays(date: LocalDate, days: number): LocalDate {
  if (!Number.isInteger(days)) throw new RangeError('days must be an integer');
  return new Date(toUtcMs(date) + days * DAY_MS).toISOString().slice(0, 10) as LocalDate;
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return (toUtcMs(to) - toUtcMs(from)) / DAY_MS;
}

export function compareLocalDates(a: LocalDate, b: LocalDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** "30 September 2026" */
export function formatLongDate(date: LocalDate): string {
  const { year, month, day } = splitDate(date)!;
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** "1–30 September 2026", "8 September – 18 December 2026", "15 December 2026 – 10 January 2027" */
export function formatDateRange(start: LocalDate, end: LocalDate): string {
  if (start === end) return formatLongDate(start);
  const s = splitDate(start)!;
  const e = splitDate(end)!;
  if (s.year === e.year && s.month === e.month)
    return `${s.day}–${e.day} ${MONTHS[e.month - 1]} ${e.year}`;
  if (s.year === e.year) return `${s.day} ${MONTHS[s.month - 1]} – ${formatLongDate(end)}`;
  return `${formatLongDate(start)} – ${formatLongDate(end)}`;
}

/** LocalDate -> the UTC-midnight Date that Prisma expects for a Postgres `date` column. */
export function toDbDate(date: LocalDate): Date {
  return new Date(toUtcMs(date));
}

/** A Postgres `date` value from Prisma (UTC midnight) -> LocalDate. */
export function fromDbDate(value: Date): LocalDate {
  return value.toISOString().slice(0, 10) as LocalDate;
}

function splitDate(value: string): { year: number; month: number; day: number } | null {
  const match = LOCAL_DATE.exec(value);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function toUtcMs(date: LocalDate): number {
  const { year, month, day } = splitDate(date)!;
  return Date.UTC(year, month - 1, day);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
