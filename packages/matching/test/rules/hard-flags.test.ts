import { describe, expect, it } from 'vitest';
import { summary, world } from '../builders';

// Hard flags: any one of them blocks auto-crediting, however good the identity and amount look.

const adeyemi = () =>
  world()
    .family('f1', 'Funke Adeyemi')
    .student({ id: 'ayo', family: 'f1', first: 'Ayomide', last: 'Adeyemi', fee: 195_000 });

describe('possible duplicate', () => {
  it('flags the same sender and amount a few minutes apart; the first still matches', () => {
    const w = adeyemi()
      .credit('first', 'NIP TRANSFER FROM FUNKE ADEYEMI / SCHOOL FEES', 195_000, {
        at: '2026-09-06T10:14:00',
      })
      .credit('again', 'NIP TRANSFER FROM FUNKE ADEYEMI / SCHOOL FEES', 195_000, {
        at: '2026-09-06T10:16:00',
      });
    expect(summary(w.outcome('first')).status).toBe('AUTO_MATCHED');
    const o = w.outcome('again');
    expect(o).toMatchObject({
      status: 'NEEDS_CONFIRMATION',
      flags: ['POSSIBLE_DUPLICATE'],
      allocations: [],
    });
    expect(o.reasons).toContainEqual({ code: 'DUPLICATE_OF', creditId: 'first', minutesApart: 2 });
    expect(o.suggestion).toMatchObject({ action: 'DUPLICATE', duplicateOf: 'first' });
  });

  it('checks against credits decided in earlier runs too', () => {
    const w = adeyemi()
      .earlierCredit('old', 'NIP TRANSFER FROM FUNKE ADEYEMI / SCHOOL FEES', 195_000, {
        at: '2026-09-06T10:14:00',
      })
      .credit('again', 'NIP TRANSFER FROM FUNKE ADEYEMI / SCHOOL FEES', 195_000, {
        at: '2026-09-06T10:20:00',
      });
    expect(w.outcome('again').flags).toEqual(['POSSIBLE_DUPLICATE']);
  });

  it('only looks back in time: the original is never flagged against a later repeat a person marked as duplicate', () => {
    const w = adeyemi()
      .earlierCredit('repeat', 'NIP TRANSFER FROM FUNKE ADEYEMI / SCHOOL FEES', 195_000, {
        at: '2026-09-06T10:16:00',
      })
      .credit('original', 'NIP TRANSFER FROM FUNKE ADEYEMI / SCHOOL FEES', 195_000, {
        at: '2026-09-06T10:14:00',
      });
    expect(summary(w.outcome('original'))).toMatchObject({ status: 'AUTO_MATCHED', flags: [] });
  });

  it('uses the same day when the bank gives no times', () => {
    const w = adeyemi()
      .credit('a', 'CASH DEPOSIT BY FUNKE ADEYEMI FOR AYOMIDE ADEYEMI', 100_000, {
        at: '2026-09-06T00:00:00',
        noTime: true,
      })
      .credit('b', 'CASH DEPOSIT BY FUNKE ADEYEMI FOR AYOMIDE ADEYEMI', 100_000, {
        at: '2026-09-06T00:00:00',
        noTime: true,
      });
    expect(w.outcome('b').reasons).toContainEqual({
      code: 'DUPLICATE_OF',
      creditId: 'a',
      minutesApart: null,
    });
  });

  it('does not flag a different amount, a different sender, or a gap longer than the window', () => {
    const w = adeyemi()
      .student({ id: 'bola', family: 'f1', first: 'Bolatito', last: 'Adeyemi', fee: 195_000 })
      .credit('a', 'NIP TRANSFER FROM FUNKE ADEYEMI / AYOMIDE ADEYEMI FEES', 100_000, {
        at: '2026-09-06T10:14:00',
      })
      .credit('b', 'NIP TRANSFER FROM FUNKE ADEYEMI / BOLATITO ADEYEMI FEES', 100_000, {
        at: '2026-09-06T10:40:00',
      })
      .credit('c', 'NIP TRANSFER FROM FUNKE ADEYEMI / AYOMIDE ADEYEMI FEES', 95_000, {
        at: '2026-09-06T10:41:00',
      });
    expect(w.run().map((o) => o.flags)).toEqual([[], [], []]);
  });
});

describe('non-fee narration', () => {
  it('flags uniform and books, and suggests "not a fee"', () => {
    const o = adeyemi()
      .credit('c1', 'NIP TRANSFER FROM FUNKE ADEYEMI / UNIFORM AND BOOKS', 38_500)
      .outcome('c1');
    expect(o).toMatchObject({
      status: 'NEEDS_CONFIRMATION',
      flags: ['NON_FEE_NARRATION'],
      allocations: [],
    });
    expect(o.reasons).toContainEqual({ code: 'NON_FEE_WORDS', words: ['UNIFORM', 'BOOKS'] });
    expect(o.suggestion?.action).toBe('NOT_A_FEE');
  });

  it('matches plurals and whole words only', () => {
    expect(
      adeyemi().credit('c1', 'NIP TRANSFER FROM FUNKE ADEYEMI / TEXTBOOKS', 15_000).outcome('c1')
        .flags,
    ).toEqual(['NON_FEE_NARRATION']);
    expect(
      adeyemi().credit('c1', 'NIP TRANSFER FROM FUNKE ADEYEMI / SCHOOL FEES', 195_000).outcome('c1')
        .flags,
    ).toEqual([]);
  });

  it('uses the school’s own list (a school that bills bus as a fee leaves BUS off it)', () => {
    const w = adeyemi().credit('c1', 'NIP TRANSFER FROM FUNKE ADEYEMI / BUS', 60_000);
    expect(w.outcome('c1').flags).not.toContain('NON_FEE_NARRATION');
    w.settings = { ...w.settings, nonFeeWords: [...w.settings.nonFeeWords, 'BUS'] };
    expect(w.outcome('c1').flags).toContain('NON_FEE_NARRATION');
  });
});

describe('company payer with no child named', () => {
  it('flags it and lists children whose balance fits', () => {
    const o = adeyemi()
      .credit('c1', 'TRF FROM HALLMARK LOGISTICS LTD / SCHOOL FEES PAYMENT', 195_000)
      .outcome('c1');
    expect(o).toMatchObject({
      status: 'NEEDS_CONFIRMATION',
      flags: ['COMPANY_PAYER_NO_CHILD'],
      allocations: [],
    });
    expect(o.suggestion?.studentIds).toEqual(['ayo']);
  });

  it('does not flag a company that names the child', () => {
    const o = adeyemi()
      .credit('c1', 'TRF FROM HALLMARK LOGISTICS LTD / FEES AYOMIDE ADEYEMI', 195_000)
      .outcome('c1');
    expect(o.flags).toEqual([]);
  });
});

describe('cash deposit with only a class code', () => {
  it('flags it and lists the children in that class whose balance fits', () => {
    const w = world()
      .student({ id: 'n1', family: 'a', first: 'Gift', last: 'Etim', cls: 'NUR2', fee: 170_000 })
      .student({ id: 'n2', family: 'b', first: 'Joel', last: 'Bassey', cls: 'NUR2', fee: 170_000 })
      .student({ id: 'n3', family: 'c', first: 'Esther', last: 'Uzor', cls: 'NUR2', fee: 230_000 })
      .student({ id: 'p1', family: 'd', first: 'Ruth', last: 'Ojo', cls: 'PRY3', fee: 170_000 })
      .credit('c1', 'CASH DEP NUR 2', 170_000);
    const o = w.outcome('c1');
    expect(o).toMatchObject({
      status: 'NEEDS_CONFIRMATION',
      flags: ['CASH_DEPOSIT_CLASS_ONLY'],
      allocations: [],
    });
    expect(o.reasons).toContainEqual({
      code: 'CASH_WITH_CLASS_ONLY',
      classId: 'NUR2',
      fittingStudentIds: ['n1', 'n2'],
    });
  });

  it('does not flag a named cash deposit', () => {
    const o = adeyemi()
      .credit('c1', 'CASH DEPOSIT BY FUNKE ADEYEMI FOR AYOMIDE ADEYEMI PRY 3', 195_000)
      .outcome('c1');
    expect(summary(o).status).toBe('AUTO_MATCHED');
  });
});
