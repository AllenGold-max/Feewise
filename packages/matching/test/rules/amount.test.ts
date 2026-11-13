import { describe, expect, it } from 'vitest';
import { summary, world } from '../builders';

// Does the amount fit? Exact balance, fee without extras, siblings' total, part payments, and amounts that fit nobody.

const okafor = () =>
  world().family('f1', 'Uche Okafor').student({
    id: 'chioma',
    family: 'f1',
    first: 'Chioma',
    last: 'Okafor',
    fee: 255_000,
    extras: 60_000,
  });

describe('exact amounts', () => {
  it('matches the full balance, including extras and arrears', () => {
    const o = okafor()
      .credit('c1', 'NIP TRANSFER FROM UCHE OKAFOR / CHIOMA OKAFOR FEES', 255_000)
      .outcome('c1');
    expect(summary(o)).toEqual({
      status: 'AUTO_MATCHED',
      method: 'DIRECT',
      flags: [],
      allocations: [['chioma', 255_000]],
    });
    expect(o.reasons).toContainEqual({ code: 'AMOUNT_IS_BALANCE', studentId: 'chioma' });
  });

  it('matches the fee without the optional extras', () => {
    const o = okafor()
      .credit('c1', 'NIP TRANSFER FROM UCHE OKAFOR / CHIOMA OKAFOR FEES', 195_000)
      .outcome('c1');
    expect(summary(o)).toEqual({
      status: 'AUTO_MATCHED',
      method: 'DIRECT',
      flags: [],
      allocations: [['chioma', 195_000]],
    });
    expect(o.reasons).toContainEqual({
      code: 'AMOUNT_IS_FEE_WITHOUT_EXTRAS',
      studentId: 'chioma',
      extrasKobo: 6_000_000,
    });
  });
});

describe('part payments (instalments)', () => {
  it('applies a part payment against the running balance, in time order', () => {
    const w = okafor()
      .credit('late', 'NIP TRANSFER FROM UCHE OKAFOR / CHIOMA OKAFOR BALANCE', 155_000, {
        at: '2026-09-20T09:00:00',
      })
      .credit('early', 'NIP TRANSFER FROM UCHE OKAFOR / CHIOMA OKAFOR PART PAYMENT', 100_000, {
        at: '2026-09-02T09:00:00',
      });
    expect(summary(w.outcome('early'))).toEqual({
      status: 'AUTO_MATCHED',
      method: 'INSTALMENT',
      flags: [],
      allocations: [['chioma', 100_000]],
    });
    // The second payment clears exactly what was left: still an instalment, not a fresh full payment.
    expect(summary(w.outcome('late'))).toEqual({
      status: 'AUTO_MATCHED',
      method: 'INSTALMENT',
      flags: [],
      allocations: [['chioma', 155_000]],
    });
    expect(w.outcome('early').reasons).toContainEqual({
      code: 'PART_PAYMENT',
      studentId: 'chioma',
      balanceBeforeKobo: 25_500_000,
      balanceAfterKobo: 15_500_000,
    });
  });

  it('counts money already applied before this run', () => {
    const w = world()
      .family('f1', 'Uche Okafor')
      .student({
        id: 'chioma',
        family: 'f1',
        first: 'Chioma',
        last: 'Okafor',
        fee: 255_000,
        paid: 200_000,
      })
      .credit('c1', 'NIP TRANSFER FROM UCHE OKAFOR / CHIOMA OKAFOR FEES', 55_000);
    expect(summary(w.outcome('c1'))).toMatchObject({
      status: 'AUTO_MATCHED',
      method: 'INSTALMENT',
    });
  });

  it('flags tiny amounts below the minimum instalment', () => {
    const o = okafor()
      .credit('c1', 'NIP TRANSFER FROM UCHE OKAFOR / CHIOMA OKAFOR', 2_000)
      .outcome('c1');
    expect(o).toMatchObject({
      status: 'NEEDS_CONFIRMATION',
      flags: ['AMOUNT_FITS_NOBODY'],
      allocations: [],
    });
  });
});

describe('overpayment', () => {
  it('flags more than the balance, and suggests applying it all to the child', () => {
    const o = okafor()
      .credit('c1', 'NIP TRANSFER FROM UCHE OKAFOR / CHIOMA OKAFOR FEES', 300_000)
      .outcome('c1');
    expect(o).toMatchObject({
      status: 'NEEDS_CONFIRMATION',
      flags: ['OVERPAYMENT'],
      allocations: [],
    });
    expect(o.reasons).toContainEqual({
      code: 'AMOUNT_OVER_BALANCE',
      studentId: 'chioma',
      balanceKobo: 25_500_000,
    });
    expect(o.suggestion?.allocations).toEqual([{ studentId: 'chioma', amountKobo: 30_000_000 }]);
  });

  it('flags a second full payment for a child who has already paid', () => {
    const w = okafor()
      .credit('c1', 'NIP TRANSFER FROM UCHE OKAFOR / CHIOMA OKAFOR FEES', 255_000, {
        at: '2026-09-02T09:00:00',
      })
      .credit('c2', 'NIP TRANSFER FROM UCHE OKAFOR / CHIOMA OKAFOR FEES 2', 255_000, {
        at: '2026-09-15T09:00:00',
      });
    expect(w.outcome('c2').flags).toEqual(['OVERPAYMENT']);
  });
});
