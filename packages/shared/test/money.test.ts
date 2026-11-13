import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyBps,
  formatNaira,
  formatPercent,
  fromDbKobo,
  parseNairaToKobo,
  ratioBps,
  splitKobo,
  sumKobo,
  toDbKobo,
  toKobo,
  type Kobo,
} from '../src/money';

const k = (n: number) => toKobo(n);

describe('toKobo / fromDbKobo / toDbKobo', () => {
  it('accepts safe integers', () => {
    expect(toKobo(18_500_000)).toBe(18_500_000);
    expect(toKobo(-500)).toBe(-500);
    expect(toKobo(0)).toBe(0);
  });

  it('rejects fractions, NaN and unsafe integers', () => {
    expect(() => toKobo(1.5)).toThrow();
    expect(() => toKobo(Number.NaN)).toThrow();
    expect(() => toKobo(2 ** 53)).toThrow();
  });

  it('converts at the DB boundary in both directions', () => {
    expect(fromDbKobo(18_500_000n)).toBe(18_500_000);
    expect(toDbKobo(k(18_500_000))).toBe(18_500_000n);
    expect(() => fromDbKobo(2n ** 60n)).toThrow();
  });
});

describe('parseNairaToKobo', () => {
  it.each([
    ['1,234.50', 123_450],
    ['1234', 123_400],
    ['1,234.5', 123_450],
    ['₦185,000.00', 18_500_000],
    ['NGN 185,000', 18_500_000],
    ['NGN185,000.00', 18_500_000],
    [' 0.01 ', 1],
    ['0', 0],
    ['-5,000.00', -500_000],
    ['265000.00', 26_500_000],
  ])('parses %j', (input, expected) => {
    expect(parseNairaToKobo(input)).toBe(expected);
  });

  it.each([
    '',
    '   ',
    'abc',
    '1.234',
    '12,34',
    '1,23,456',
    '1e5',
    '--5',
    '1,234.',
    '₦',
    '999,999,999,999,999.00',
  ])('rejects %j', (input) => {
    expect(parseNairaToKobo(input)).toBeNull();
  });

  it('round-trips with formatNaira({ kobo: true })', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e12, max: 1e12 }), (n) => {
        expect(parseNairaToKobo(formatNaira(k(n), { kobo: true }))).toBe(n);
      }),
    );
  });
});

describe('formatNaira', () => {
  it.each([
    [18_500_000, '₦185,000'],
    [18_500_050, '₦185,001'], // 50 kobo rounds up
    [18_500_049, '₦185,000'],
    [0, '₦0'],
    [-500_000, '-₦5,000'],
    [-50, '-₦1'], // rounds half away from zero
    [123_456_789_00, '₦123,456,789'],
  ])('formats %d as %s', (n, expected) => {
    expect(formatNaira(k(n))).toBe(expected);
  });

  it('shows kobo when asked', () => {
    expect(formatNaira(k(123_450), { kobo: true })).toBe('₦1,234.50');
    expect(formatNaira(k(5), { kobo: true })).toBe('₦0.05');
    expect(formatNaira(k(-123_405), { kobo: true })).toBe('-₦1,234.05');
  });

  it.each([
    [1_340_000_000, '₦13.4m'],
    [1_300_000_000, '₦13m'],
    [1_345_000_000, '₦13.5m'],
    [100_000_000, '₦1m'],
    [99_995_000, '₦999,950'], // under ₦1m stays exact
    [125_000_000_000, '₦1.3bn'],
    [99_996_000_000, '₦1bn'], // ₦999.96m rounds up into billions
    [-1_340_000_000, '-₦13.4m'],
  ])('compact: %d as %s', (n, expected) => {
    expect(formatNaira(k(n), { compact: true })).toBe(expected);
  });
});

describe('splitKobo', () => {
  it('splits evenly when it can', () => {
    expect(splitKobo(k(30_000), [k(1), k(1), k(1)])).toEqual([10_000, 10_000, 10_000]);
  });

  it('gives leftover kobo to the largest remainders, earliest first on ties', () => {
    expect(splitKobo(k(100), [k(1), k(1), k(1)])).toEqual([34, 33, 33]);
    expect(splitKobo(k(101), [k(1), k(2)])).toEqual([34, 67]);
  });

  it('splits a short sibling payment in proportion to each child’s fee', () => {
    // ₦380,000 paid against fees of ₦185,000 + ₦240,000 (₦45,000 short).
    expect(splitKobo(k(38_000_000), [k(18_500_000), k(24_000_000)])).toEqual([
      16_541_176, 21_458_824,
    ]);
  });

  it('returns zeros for a zero total', () => {
    expect(splitKobo(k(0), [k(5), k(7)])).toEqual([0, 0]);
  });

  it('rejects empty, all-zero or negative weights and negative totals', () => {
    expect(() => splitKobo(k(100), [])).toThrow();
    expect(() => splitKobo(k(100), [k(0), k(0)])).toThrow();
    expect(() => splitKobo(k(100), [k(5), k(-1)])).toThrow();
    expect(() => splitKobo(k(-100), [k(1)])).toThrow();
  });

  it('always sums to the total, never goes negative, and stays within 1 kobo of the exact share', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 5_000_000_000 }),
        fc
          .array(fc.integer({ min: 0, max: 50_000_000 }), { minLength: 1, maxLength: 6 })
          .filter((ws) => ws.some((w) => w > 0)),
        (total, weights) => {
          const parts = splitKobo(k(total), weights.map(k));
          expect(parts).toHaveLength(weights.length);
          expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
          const sumW = BigInt(weights.reduce((a, b) => a + b, 0));
          parts.forEach((p, i) => {
            expect(p).toBeGreaterThanOrEqual(0);
            // |p * W - total * w| < W  <=>  p is within one kobo of the exact share
            const diff = BigInt(p) * sumW - BigInt(total) * BigInt(weights[i]!);
            expect(diff < sumW && -diff < sumW).toBe(true);
          });
        },
      ),
    );
  });
});

describe('sumKobo', () => {
  it('adds amounts', () => {
    expect(sumKobo([k(100), k(250), k(-50)])).toBe(300);
    expect(sumKobo([])).toBe(0);
  });

  it('throws if the sum is no longer a safe integer', () => {
    expect(() => sumKobo([k(Number.MAX_SAFE_INTEGER), k(1)])).toThrow();
  });
});

describe('ratioBps / applyBps / formatPercent', () => {
  it('computes basis points with half-up rounding', () => {
    expect(ratioBps(k(71), k(100))).toBe(7_100);
    expect(ratioBps(k(2), k(3))).toBe(6_667);
    expect(ratioBps(k(1), k(3))).toBe(3_333);
    expect(ratioBps(k(5), k(0))).toBe(0);
  });

  it('applies basis points to an amount with half-up rounding', () => {
    expect(applyBps(k(18_500_000), 5_000)).toBe(9_250_000);
    expect(applyBps(k(333), 5_000)).toBe(167);
    expect(applyBps(k(26_500_000), 2_500)).toBe(6_625_000);
  });

  it('formats a whole percent, rounding once at display', () => {
    expect(formatPercent(7_149)).toBe('71%');
    expect(formatPercent(7_150)).toBe('72%');
    expect(formatPercent(10_000)).toBe('100%');
    expect(formatPercent(0)).toBe('0%');
  });
});

// Compile-time check: plain numbers are not Kobo.
// @ts-expect-error a bare number must go through toKobo()
const _notKobo: Kobo = 5;
