import { asLocalDate, toKobo } from '@feewise/shared';
import { describe, expect, it } from 'vitest';
import { guessBankName } from '../../src/modules/imports/bank-name';
import { fingerprintCredits } from '../../src/modules/imports/fingerprint';
import type { ParsedCredit } from '../../src/modules/imports/statement-mapping';

const credit = (overrides: Partial<ParsedCredit> = {}): ParsedCredit => ({
  rowNumber: 12,
  valueDate: asLocalDate('2026-09-06'),
  postedAt: '2026-09-06T09:14:00.000Z',
  amountKobo: toKobo(18_500_000),
  narration: 'NIP TRANSFER FROM BIMPE ADEBAYO / SCHOOL FEES',
  senderName: 'BIMPE ADEBAYO',
  reference: 'NIP260906123456789',
  channel: 'TRANSFER',
  ...overrides,
});

describe('fingerprintCredits', () => {
  it('is stable across uploads of the same statement', () => {
    const rows = [credit(), credit({ amountKobo: toKobo(500_000) })];
    expect(fingerprintCredits(rows)).toEqual(fingerprintCredits(rows));
    expect(fingerprintCredits(rows)[0]).toMatch(/^[0-9a-f]{40}$/);
  });

  it('ignores row numbers, case and spacing in the narration', () => {
    const [a] = fingerprintCredits([credit()]);
    const [b] = fingerprintCredits([
      credit({ rowNumber: 99, narration: '  nip transfer from bimpe  adebayo / school fees ' }),
    ]);
    expect(a).toBe(b);
  });

  it('tells apart payments that differ in date, time, amount, narration or reference', () => {
    const base = fingerprintCredits([credit()])[0];
    for (const change of [
      { valueDate: asLocalDate('2026-09-07') },
      { postedAt: '2026-09-06T09:16:00.000Z' },
      { amountKobo: toKobo(18_500_001) },
      { narration: 'SCHOOL FEES' },
      { reference: 'NIP260906999999999' },
    ]) {
      expect(fingerprintCredits([credit(change)])[0]).not.toBe(base);
    }
  });

  it('keeps two genuinely identical rows in one statement as two payments', () => {
    const noTime = credit({ postedAt: null, reference: null });
    const prints = fingerprintCredits([noTime, noTime, credit()]);
    expect(new Set(prints).size).toBe(3);
    expect(fingerprintCredits([noTime, noTime])).toEqual(prints.slice(0, 2));
  });
});

describe('guessBankName', () => {
  it.each([
    [[['GUARANTY TRUST BANK PLC'], ['CUSTOMER ACCOUNT STATEMENT']], 'GTBank'],
    [[['Access Bank Plc - Statement of Account']], 'Access Bank'],
    [[['ZENITH BANK'], ['Account Name:', 'BROOKFIELD']], 'Zenith Bank'],
    [[['United Bank for Africa']], 'UBA'],
    [[['First City Monument Bank']], 'FCMB'],
    [[['Moniepoint MFB statement']], 'Moniepoint'],
  ])('reads the bank from the preamble: %j', (rows, bank) => {
    expect(guessBankName(rows)).toBe(bank);
  });

  it('returns null when the preamble does not name a bank', () => {
    expect(
      guessBankName([['Statement of account'], ['Account Name:', 'BROOKFIELD ACADEMY']]),
    ).toBeNull();
    expect(guessBankName([])).toBeNull();
  });
});
