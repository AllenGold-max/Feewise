import { toKobo } from '@feewise/shared';
import { describe, expect, it } from 'vitest';
import { checkSplit, type SplitRow } from './split';

const row = (studentId: string, amountText: string): SplitRow => ({
  studentId,
  name: studentId,
  className: null,
  balanceKobo: toKobo(0),
  amountText,
});

describe('checkSplit', () => {
  const total = toKobo(34_500_000); // ₦345,000

  it('is ready when the parts add up exactly to the payment', () => {
    const result = checkSplit(total, [row('ada', '160,000'), row('chidi', '185,000.00')]);
    expect(result).toEqual({
      ready: true,
      remainingKobo: 0,
      allocations: [
        { studentId: 'ada', amountKobo: 16_000_000 },
        { studentId: 'chidi', amountKobo: 18_500_000 },
      ],
      problem: null,
    });
  });

  it('says how much is left to apply, or how much too much', () => {
    expect(checkSplit(total, [row('ada', '100,000')])).toMatchObject({
      ready: false,
      remainingKobo: 24_500_000,
      problem: 'LEFT_OVER',
    });
    expect(checkSplit(total, [row('ada', '400,000')])).toMatchObject({
      ready: false,
      remainingKobo: -5_500_000,
      problem: 'TOO_MUCH',
    });
  });

  it('flags amounts it cannot read, zero amounts, no children, and the same child twice', () => {
    expect(checkSplit(total, [row('ada', 'abc')]).problem).toBe('BAD_AMOUNT');
    expect(checkSplit(total, [row('ada', '0'), row('chidi', '345,000')]).problem).toBe(
      'BAD_AMOUNT',
    );
    expect(checkSplit(total, []).problem).toBe('NO_CHILDREN');
    expect(checkSplit(total, [row('ada', '100,000'), row('ada', '245,000')]).problem).toBe(
      'SAME_CHILD_TWICE',
    );
  });
});
