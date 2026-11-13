import { applyBps, sumKobo, toKobo, type Kobo } from './money';

export type DiscountInput =
  { kind: 'PERCENT'; percentBps: number } | { kind: 'FIXED'; amountKobo: Kobo };

export type ExpectedInput = {
  classFeeKobo: Kobo;
  /** The optional fee items this student takes this term (bus, feeding, ...). */
  feeItemsKobo: readonly Kobo[];
  discounts: readonly DiscountInput[];
  /** Arrears carried into the term; negative when the student carries a credit. */
  openingBalanceKobo: Kobo;
};

export type ExpectedBreakdown = {
  classFeeKobo: Kobo;
  feeItemsKobo: Kobo;
  discountKobo: Kobo;
  termChargesKobo: Kobo;
  openingBalanceKobo: Kobo;
  expectedKobo: Kobo;
};

/**
 * What a student is expected to pay for a term. The single source of truth for this sum (PLAN.md §4).
 *
 * Percentage discounts (scholarships, staff, sibling) apply to the class fee only, never to optional
 * items, and together can't exceed it. Fixed discounts then come off the term charges, which never go
 * below zero. Discounts never reduce arrears carried in from an earlier term.
 */
export function expectedForEnrolment(input: ExpectedInput): ExpectedBreakdown {
  const { classFeeKobo, feeItemsKobo, discounts, openingBalanceKobo } = input;
  if (classFeeKobo < 0) throw new RangeError('Class fee cannot be negative');
  if (feeItemsKobo.some((item) => item < 0)) throw new RangeError('Fee items cannot be negative');

  const itemsKobo = sumKobo(feeItemsKobo);

  let percentOff = 0;
  let fixedOff = 0;
  for (const discount of discounts) {
    if (discount.kind === 'PERCENT') {
      const { percentBps } = discount;
      if (!Number.isInteger(percentBps) || percentBps < 0 || percentBps > 10_000) {
        throw new RangeError('Percentage discount must be between 0 and 10000 basis points');
      }
      percentOff += applyBps(classFeeKobo, percentBps);
    } else {
      if (discount.amountKobo < 0) throw new RangeError('Fixed discount cannot be negative');
      fixedOff += discount.amountKobo;
    }
  }

  percentOff = Math.min(percentOff, classFeeKobo);
  const gross = classFeeKobo + itemsKobo;
  fixedOff = Math.min(fixedOff, gross - percentOff);

  const discountKobo = toKobo(percentOff + fixedOff);
  const termChargesKobo = toKobo(gross - discountKobo);
  return {
    classFeeKobo,
    feeItemsKobo: itemsKobo,
    discountKobo,
    termChargesKobo,
    openingBalanceKobo,
    expectedKobo: toKobo(openingBalanceKobo + termChargesKobo),
  };
}
