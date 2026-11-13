import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { expectedForEnrolment, type DiscountInput } from '../src/fees';
import { toKobo } from '../src/money';

const k = toKobo;
const pct = (percentBps: number): DiscountInput => ({ kind: 'PERCENT', percentBps });
const fixed = (amount: number): DiscountInput => ({ kind: 'FIXED', amountKobo: k(amount) });

describe('expectedForEnrolment', () => {
  it('is just the class fee when there is nothing else', () => {
    const r = expectedForEnrolment({
      classFeeKobo: k(18_500_000),
      feeItemsKobo: [],
      discounts: [],
      openingBalanceKobo: k(0),
    });
    expect(r).toEqual({
      classFeeKobo: 18_500_000,
      feeItemsKobo: 0,
      discountKobo: 0,
      termChargesKobo: 18_500_000,
      openingBalanceKobo: 0,
      expectedKobo: 18_500_000,
    });
  });

  it('adds the optional fee items the student takes', () => {
    const r = expectedForEnrolment({
      classFeeKobo: k(18_500_000),
      feeItemsKobo: [k(6_000_000), k(3_500_000)],
      discounts: [],
      openingBalanceKobo: k(0),
    });
    expect(r.feeItemsKobo).toBe(9_500_000);
    expect(r.expectedKobo).toBe(28_000_000);
  });

  it('applies percentage discounts to the class fee only, not to bus or feeding', () => {
    // 50% scholarship on ₦185,000 = ₦92,500 off; the ₦60,000 bus is charged in full.
    const r = expectedForEnrolment({
      classFeeKobo: k(18_500_000),
      feeItemsKobo: [k(6_000_000)],
      discounts: [pct(5_000)],
      openingBalanceKobo: k(0),
    });
    expect(r.discountKobo).toBe(9_250_000);
    expect(r.expectedKobo).toBe(15_250_000);
  });

  it('adds several percentage discounts together, capped at the whole class fee', () => {
    const two = expectedForEnrolment({
      classFeeKobo: k(26_500_000),
      feeItemsKobo: [],
      discounts: [pct(5_000), pct(2_500)],
      openingBalanceKobo: k(0),
    });
    expect(two.discountKobo).toBe(19_875_000);

    const over = expectedForEnrolment({
      classFeeKobo: k(26_500_000),
      feeItemsKobo: [k(6_000_000)],
      discounts: [pct(8_000), pct(5_000)],
      openingBalanceKobo: k(0),
    });
    expect(over.discountKobo).toBe(26_500_000);
    expect(over.expectedKobo).toBe(6_000_000);
  });

  it('takes fixed discounts off the term charges, never below zero', () => {
    const r = expectedForEnrolment({
      classFeeKobo: k(18_500_000),
      feeItemsKobo: [k(6_000_000)],
      discounts: [fixed(1_000_000)],
      openingBalanceKobo: k(0),
    });
    expect(r.expectedKobo).toBe(23_500_000);

    const big = expectedForEnrolment({
      classFeeKobo: k(18_500_000),
      feeItemsKobo: [],
      discounts: [fixed(50_000_000)],
      openingBalanceKobo: k(0),
    });
    expect(big.termChargesKobo).toBe(0);
    expect(big.discountKobo).toBe(18_500_000);
  });

  it('adds arrears carried in, and subtracts a credit carried in', () => {
    const arrears = expectedForEnrolment({
      classFeeKobo: k(18_500_000),
      feeItemsKobo: [],
      discounts: [],
      openingBalanceKobo: k(4_500_000),
    });
    expect(arrears.expectedKobo).toBe(23_000_000);

    const credit = expectedForEnrolment({
      classFeeKobo: k(18_500_000),
      feeItemsKobo: [],
      discounts: [],
      openingBalanceKobo: k(-2_000_000),
    });
    expect(credit.expectedKobo).toBe(16_500_000);
  });

  it('never lets discounts reduce arrears', () => {
    const r = expectedForEnrolment({
      classFeeKobo: k(18_500_000),
      feeItemsKobo: [],
      discounts: [fixed(50_000_000)],
      openingBalanceKobo: k(4_500_000),
    });
    expect(r.expectedKobo).toBe(4_500_000);
  });

  it('rejects impossible inputs', () => {
    expect(() =>
      expectedForEnrolment({
        classFeeKobo: k(-1),
        feeItemsKobo: [],
        discounts: [],
        openingBalanceKobo: k(0),
      }),
    ).toThrow();
    expect(() =>
      expectedForEnrolment({
        classFeeKobo: k(100),
        feeItemsKobo: [k(-5)],
        discounts: [],
        openingBalanceKobo: k(0),
      }),
    ).toThrow();
    expect(() =>
      expectedForEnrolment({
        classFeeKobo: k(100),
        feeItemsKobo: [],
        discounts: [pct(-1)],
        openingBalanceKobo: k(0),
      }),
    ).toThrow();
    expect(() =>
      expectedForEnrolment({
        classFeeKobo: k(100),
        feeItemsKobo: [],
        discounts: [fixed(-1)],
        openingBalanceKobo: k(0),
      }),
    ).toThrow();
  });

  it('always equals opening balance + term charges, with charges between 0 and fee + items', () => {
    const discount = fc.oneof(
      fc.integer({ min: 0, max: 10_000 }).map(pct),
      fc.integer({ min: 0, max: 40_000_000 }).map(fixed),
    );
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 40_000_000 }),
        fc.array(fc.integer({ min: 0, max: 10_000_000 }), { maxLength: 3 }),
        fc.array(discount, { maxLength: 3 }),
        fc.integer({ min: -10_000_000, max: 40_000_000 }),
        (fee, items, discounts, opening) => {
          const r = expectedForEnrolment({
            classFeeKobo: k(fee),
            feeItemsKobo: items.map(k),
            discounts,
            openingBalanceKobo: k(opening),
          });
          const gross = fee + items.reduce((a, b) => a + b, 0);
          expect(r.expectedKobo).toBe(r.openingBalanceKobo + r.termChargesKobo);
          expect(r.termChargesKobo).toBe(gross - r.discountKobo);
          expect(r.termChargesKobo).toBeGreaterThanOrEqual(0);
          expect(r.termChargesKobo).toBeLessThanOrEqual(gross);
        },
      ),
    );
  });
});
