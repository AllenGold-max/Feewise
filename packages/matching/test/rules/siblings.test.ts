import { describe, expect, it } from 'vitest';
import { summary, world } from '../builders';

const okonkwo = () =>
  world()
    .family('okonkwo', 'Ikechukwu Okonkwo', 'Ngozi Okonkwo')
    .student({
      id: 'chidi',
      family: 'okonkwo',
      first: 'Chidiebere',
      last: 'Okonkwo',
      fee: 200_000,
      knownAs: ['Chidi'],
    })
    .student({
      id: 'ada',
      family: 'okonkwo',
      first: 'Adaeze',
      last: 'Okonkwo',
      fee: 190_000,
      knownAs: ['Ada'],
    });

describe('one transfer for several children', () => {
  it('splits an exact total by each child’s own balance', () => {
    const o = okonkwo()
      .credit('c1', 'NIP TRANSFER FROM IKECHUKWU OKONKWO / SCHOOL FEES', 390_000)
      .outcome('c1');
    expect(summary(o)).toEqual({
      status: 'AUTO_MATCHED',
      method: 'SIBLING',
      flags: [],
      allocations: [
        ['chidi', 200_000],
        ['ada', 190_000],
      ],
    });
    expect(o.reasons).toContainEqual({
      code: 'AMOUNT_IS_SIBLINGS_TOTAL',
      studentIds: ['chidi', 'ada'],
    });
  });

  it('is "very likely" when a listed parent pays exactly what the children owe', () => {
    const o = okonkwo()
      .credit('c1', 'NIP TRANSFER FROM IKECHUKWU OKONKWO / SCHOOL FEES', 390_000)
      .outcome('c1');
    expect(o.confidence).toBeGreaterThanOrEqual(85);
  });

  it('stays "possible" for a part payment identified only by the parent', () => {
    const w = world()
      .family('f1', 'Funke Adeyemi')
      .student({ id: 'ayo', family: 'f1', first: 'Ayomide', last: 'Adeyemi' })
      .credit('c1', 'NIP TRANSFER FROM FUNKE ADEYEMI / PART PAYMENT', 100_000);
    const o = w.outcome('c1');
    expect(o.status).toBe('AUTO_MATCHED');
    expect(o.confidence).toBe(80);
  });

  it('works when the children are named, with or without extras', () => {
    const w = okonkwo().credit(
      'c1',
      'TRF FROM MR IKECHUKWU OKONKWO / FEES FOR CHIDI AND ADA',
      390_000,
    );
    expect(summary(w.outcome('c1')).method).toBe('SIBLING');
  });

  it('picks the right subset of three children', () => {
    const w = okonkwo()
      .student({ id: 'ebuka', family: 'okonkwo', first: 'Ebuka', last: 'Okonkwo', fee: 245_000 })
      .credit('c1', 'NIP TRANSFER FROM NGOZI OKONKWO / SCHOOL FEES', 445_000);
    expect(summary(w.outcome('c1')).allocations).toEqual([
      ['chidi', 200_000],
      ['ebuka', 245_000],
    ]);
  });

  it('flags a named-children transfer that is short, and suggests a split by balance', () => {
    const o = okonkwo()
      .credit('c1', 'NIP TRANSFER FROM IKECHUKWU OKONKWO / CHIDI AND ADA FEES', 345_000)
      .outcome('c1');
    expect(o).toMatchObject({
      status: 'NEEDS_CONFIRMATION',
      flags: ['SIBLING_AMOUNT_MISMATCH'],
      allocations: [],
    });
    expect(o.reasons).toContainEqual({
      code: 'SIBLINGS_SHORT',
      studentIds: ['chidi', 'ada'],
      shortByKobo: 4_500_000,
    });
    const split = o.suggestion!.allocations;
    expect(split.map((a) => a.studentId)).toEqual(['chidi', 'ada']);
    expect(split.reduce((s, a) => s + a.amountKobo, 0)).toBe(34_500_000);
  });

  it('asks which child when the parent pays an amount that fits more than one', () => {
    const w = world()
      .family('b', 'Bimpe Adebayo')
      .student({ id: 'kehinde', family: 'b', first: 'Kehinde', last: 'Adebayo', fee: 210_000 })
      .student({ id: 'taiwo', family: 'b', first: 'Taiwo', last: 'Adebayo', fee: 210_000 })
      .credit('c1', 'NIP TRANSFER FROM BIMPE ADEBAYO / SCHOOL FEES', 210_000);
    expect(w.outcome('c1')).toMatchObject({
      status: 'NEEDS_CONFIRMATION',
      flags: ['WHICH_CHILD'],
      allocations: [],
    });
  });

  it('asks which child for a part payment from a parent of several', () => {
    const o = okonkwo()
      .credit('c1', 'NIP TRANSFER FROM IKECHUKWU OKONKWO / PART PAYMENT', 100_000)
      .outcome('c1');
    expect(o.flags).toEqual(['WHICH_CHILD']);
    expect(o.suggestion?.studentIds).toEqual(['chidi', 'ada']);
  });
});
