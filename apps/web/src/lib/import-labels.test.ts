import { asLocalDate, toKobo, type ImportSummary } from '@feewise/shared';
import { describe, expect, it } from 'vitest';
import { dateFormatLabel, importHeadline, skippedSentence } from './import-labels';

describe('skippedSentence', () => {
  it('says how many rows and why, with the first row numbers', () => {
    expect(skippedSentence({ reason: 'NO_DATE', count: 1, rowNumbers: [3] })).toBe(
      '1 row had no date (row 3).',
    );
    expect(skippedSentence({ reason: 'BAD_DATE', count: 2, rowNumbers: [4, 10] })).toBe(
      '2 rows had a date we couldn’t read (rows 4 and 10).',
    );
    expect(skippedSentence({ reason: 'BAD_AMOUNT', count: 12, rowNumbers: [2, 3, 4, 5, 6] })).toBe(
      '12 rows had an amount we couldn’t read (rows 2, 3, 4, 5, 6 and 7 more).',
    );
    expect(skippedSentence({ reason: 'BOTH_AMOUNTS', count: 1, rowNumbers: [7] })).toBe(
      '1 row had amounts in both money in and money out (row 7).',
    );
  });
});

describe('dateFormatLabel', () => {
  it('shows each format with an example', () => {
    expect(dateFormatLabel('DD-MMM-YYYY')).toBe('01-Sep-2026');
    expect(dateFormatLabel('DD/MM/YYYY')).toBe('30/09/2026 (day first)');
    expect(dateFormatLabel('MM/DD/YYYY')).toBe('09/30/2026 (month first)');
  });
});

describe('importHeadline', () => {
  const base: ImportSummary = {
    id: 'x',
    status: 'DONE',
    bankName: 'GTBank',
    uploadedAt: '2026-10-01T09:00:00.000Z',
    finishedAt: '2026-10-01T09:00:05.000Z',
    periodStart: asLocalDate('2026-09-01'),
    periodEnd: asLocalDate('2026-09-30'),
    creditsCount: 247,
    debitsSkipped: 16,
    duplicatesSkipped: 0,
    skippedRows: [],
    errorCode: null,
  };

  it('describes each stage in plain words', () => {
    expect(importHeadline(base)).toBe('247 payments in from GTBank, 1–30 September 2026.');
    expect(importHeadline({ ...base, creditsCount: 1 })).toBe(
      '1 payment in from GTBank, 1–30 September 2026.',
    );
    expect(importHeadline({ ...base, creditsCount: 0, duplicatesSkipped: 247 })).toBe(
      'No new payments: all 247 were already in Feewise from an earlier upload.',
    );
    expect(importHeadline({ ...base, status: 'NEEDS_MAPPING', bankName: null })).toBe(
      'Waiting for you to check the columns.',
    );
    expect(importHeadline({ ...base, status: 'NEEDS_MAPPING', errorCode: 'NO_HEADER' })).toBe(
      'We couldn’t find the column headings in this file.',
    );
    expect(importHeadline({ ...base, status: 'QUEUED' })).toBe('Importing…');
    expect(importHeadline({ ...base, status: 'FAILED' })).toBe(
      'Something went wrong importing this statement.',
    );
  });

  it('keeps money values out of the headline', () => {
    expect(importHeadline(base)).not.toContain('₦');
    expect(toKobo(0)).toBe(0);
  });
});
