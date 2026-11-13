import { describe, expect, it } from 'vitest';
import {
  detectDateFormat,
  parseBankDate,
  parseStatementAmount,
} from '../../src/modules/imports/reading/bank-values';

describe('parseBankDate', () => {
  it.each([
    ['01-Sep-2026 07:25:44', 'DD-MMM-YYYY', { date: '2026-09-01', time: '07:25:44' }],
    ['01-Sep-2026', 'DD-MMM-YYYY', { date: '2026-09-01', time: null }],
    ['1 SEP 2026', 'DD-MMM-YYYY', { date: '2026-09-01', time: null }],
    ['01-SEP-26', 'DD-MMM-YYYY', { date: '2026-09-01', time: null }],
    ['30/09/2026', 'DD/MM/YYYY', { date: '2026-09-30', time: null }],
    ['30/09/2026 14:05', 'DD/MM/YYYY', { date: '2026-09-30', time: '14:05:00' }],
    ['30/09/2026 2:05 PM', 'DD/MM/YYYY', { date: '2026-09-30', time: '14:05:00' }],
    ['30/09/2026 12:05 AM', 'DD/MM/YYYY', { date: '2026-09-30', time: '00:05:00' }],
    ['09/30/2026', 'MM/DD/YYYY', { date: '2026-09-30', time: null }],
    ['2026-09-30', 'YYYY-MM-DD', { date: '2026-09-30', time: null }],
    ['2026-09-30 07:25:44', 'YYYY-MM-DD', { date: '2026-09-30', time: '07:25:44' }],
    ['30-09-2026', 'DD-MM-YYYY', { date: '2026-09-30', time: null }],
    ['30.09.2026', 'DD.MM.YYYY', { date: '2026-09-30', time: null }],
  ] as const)('reads %j as %s', (text, format, expected) => {
    expect(parseBankDate(text, format)).toEqual(expected);
  });

  it.each([
    ['31/09/2026', 'DD/MM/YYYY'],
    ['29-Feb-2026', 'DD-MMM-YYYY'],
    ['30/13/2026', 'DD/MM/YYYY'],
    ['', 'DD/MM/YYYY'],
    ['Opening Balance', 'DD-MMM-YYYY'],
    ['01-Sep-2026 25:00', 'DD-MMM-YYYY'],
    ['01-Sept-2026', 'DD/MM/YYYY'],
  ] as const)('rejects %j as %s', (text, format) => {
    expect(parseBankDate(text, format)).toBeNull();
  });
});

describe('detectDateFormat', () => {
  it('picks the format every sample fits', () => {
    expect(detectDateFormat(['01-Sep-2026 07:25:44', '02-Sep-2026 10:00:00'])).toEqual({
      format: 'DD-MMM-YYYY',
      ambiguous: false,
    });
    expect(detectDateFormat(['2026-09-01', '2026-09-30 10:00:00'])).toEqual({
      format: 'YYYY-MM-DD',
      ambiguous: false,
    });
  });

  it('uses a day above 12 to tell day/month from month/day', () => {
    expect(detectDateFormat(['01/09/2026', '25/09/2026'])).toEqual({
      format: 'DD/MM/YYYY',
      ambiguous: false,
    });
    expect(detectDateFormat(['09/01/2026', '09/25/2026'])).toEqual({
      format: 'MM/DD/YYYY',
      ambiguous: false,
    });
  });

  it('assumes day/month (the Nigerian way) when the samples cannot tell, and says so', () => {
    expect(detectDateFormat(['01/09/2026', '05/09/2026'])).toEqual({
      format: 'DD/MM/YYYY',
      ambiguous: true,
    });
  });

  it('ignores blank cells and returns null when nothing looks like a date', () => {
    expect(detectDateFormat(['', '01-Sep-2026', ''])).toEqual({
      format: 'DD-MMM-YYYY',
      ambiguous: false,
    });
    expect(detectDateFormat(['Opening Balance', 'Total'])).toBeNull();
    expect(detectDateFormat([])).toBeNull();
  });
});

describe('parseStatementAmount', () => {
  it.each([
    ['185,000.00', 18_500_000],
    ['185000', 18_500_000],
    ['4215300.25', 421_530_025],
    ['NGN 185,000.00', 18_500_000],
    ['₦185,000', 18_500_000],
    ['185,000.00 CR', 18_500_000],
    ['185,000.00CR', 18_500_000],
    ['185,000.00 DR', -18_500_000],
    ['(5,000.00)', -500_000],
    ['-5,000.00', -500_000],
    [' 0.01 ', 1],
  ])('reads %j', (text, kobo) => {
    expect(parseStatementAmount(text)).toEqual({ kind: 'AMOUNT', kobo });
  });

  it.each(['', '  ', '-', '--', '0.00', '0'])('treats %j as empty', (text) => {
    expect(parseStatementAmount(text)).toEqual({ kind: 'EMPTY' });
  });

  it.each(['abc', '1.234', '12,34', 'N/A', '1e5'])('rejects %j', (text) => {
    expect(parseStatementAmount(text)).toEqual({ kind: 'INVALID' });
  });
});
