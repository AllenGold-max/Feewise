import { describe, expect, it } from 'vitest';
import {
  addDays,
  asLocalDate,
  compareLocalDates,
  daysBetween,
  formatDateRange,
  formatLongDate,
  fromDbDate,
  isLocalDate,
  lagosDateOf,
  lagosDateTimeToIso,
  lagosToday,
  toDbDate,
} from '../src/dates';

const d = asLocalDate;

describe('isLocalDate / asLocalDate', () => {
  it.each(['2026-09-30', '2028-02-29', '2026-01-01', '2026-12-31'])('accepts %s', (s) => {
    expect(isLocalDate(s)).toBe(true);
    expect(asLocalDate(s)).toBe(s);
  });

  it.each([
    '2026-9-30',
    '2026-02-29',
    '2026-02-30',
    '2026-13-01',
    '2026-00-10',
    '30/09/2026',
    '',
    '2026-09-30T00:00',
  ])('rejects %j', (s) => {
    expect(isLocalDate(s)).toBe(false);
    expect(() => asLocalDate(s)).toThrow();
  });
});

describe('lagosDateOf / lagosToday', () => {
  it('uses Lagos time (UTC+1), not UTC', () => {
    expect(lagosDateOf(new Date('2026-09-30T22:59:59Z'))).toBe('2026-09-30');
    expect(lagosDateOf(new Date('2026-09-30T23:00:00Z'))).toBe('2026-10-01');
    expect(lagosDateOf(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
  });

  it('takes "now" as a parameter so callers can pin it', () => {
    expect(lagosToday(new Date('2026-09-15T08:00:00Z'))).toBe('2026-09-15');
  });
});

describe('date arithmetic', () => {
  it('adds days across month, year and leap boundaries', () => {
    expect(addDays(d('2026-09-30'), 1)).toBe('2026-10-01');
    expect(addDays(d('2026-12-31'), 1)).toBe('2027-01-01');
    expect(addDays(d('2026-03-01'), -1)).toBe('2026-02-28');
    expect(addDays(d('2028-03-01'), -1)).toBe('2028-02-29');
    expect(addDays(d('2026-09-30'), 14)).toBe('2026-10-14');
  });

  it('counts days between dates', () => {
    expect(daysBetween(d('2026-09-01'), d('2026-09-30'))).toBe(29);
    expect(daysBetween(d('2026-09-30'), d('2026-09-01'))).toBe(-29);
    expect(daysBetween(d('2026-09-08'), d('2026-12-18'))).toBe(101);
  });

  it('compares dates', () => {
    expect(compareLocalDates(d('2026-09-01'), d('2026-09-30'))).toBeLessThan(0);
    expect(compareLocalDates(d('2026-09-30'), d('2026-09-30'))).toBe(0);
    expect(compareLocalDates(d('2027-01-01'), d('2026-12-31'))).toBeGreaterThan(0);
  });
});

describe('formatting', () => {
  it('formats a long date', () => {
    expect(formatLongDate(d('2026-09-30'))).toBe('30 September 2026');
    expect(formatLongDate(d('2027-01-01'))).toBe('1 January 2027');
  });

  it.each([
    ['2026-09-01', '2026-09-30', '1–30 September 2026'],
    ['2026-09-08', '2026-12-18', '8 September – 18 December 2026'],
    ['2026-12-15', '2027-01-10', '15 December 2026 – 10 January 2027'],
    ['2026-09-30', '2026-09-30', '30 September 2026'],
  ])('formats the range %s to %s', (start, end, expected) => {
    expect(formatDateRange(d(start), d(end))).toBe(expected);
  });
});

describe('lagosDateTimeToIso', () => {
  it('converts Lagos wall-clock time to a UTC instant', () => {
    expect(lagosDateTimeToIso(d('2026-09-01'), '07:25:44')).toBe('2026-09-01T06:25:44.000Z');
    expect(lagosDateTimeToIso(d('2026-09-01'), '00:30:00')).toBe('2026-08-31T23:30:00.000Z');
  });

  it('rejects a malformed time', () => {
    expect(() => lagosDateTimeToIso(d('2026-09-01'), '7:25')).toThrow();
  });
});

describe('DB boundary', () => {
  it('maps a LocalDate to a UTC-midnight Date for Postgres `date` columns and back', () => {
    const db = toDbDate(d('2026-09-30'));
    expect(db.toISOString()).toBe('2026-09-30T00:00:00.000Z');
    expect(fromDbDate(db)).toBe('2026-09-30');
  });
});
