import { describe, expect, it } from 'vitest';
import { confidenceWord, reasonText, whatToCheck, type NameLookup } from '../src/explain';
import { world } from './builders';

const names = (w: ReturnType<typeof world>): NameLookup => ({
  student: (id) => {
    const s = w.students.find((x) => x.id === id)!;
    return `${s.firstName} ${s.lastName}`;
  },
  className: (id) => w.classes.find((c) => c.id === id)!.name,
});

describe('reasonText', () => {
  it('turns reason codes into plain sentences', () => {
    const w = world()
      .family('f1', 'Funke Adeyemi')
      .student({
        id: 'ayo',
        family: 'f1',
        first: 'Ayomide',
        last: 'Adeyemi',
        fee: 255_000,
        extras: 60_000,
      })
      .credit('c1', 'NIP TRANSFER FROM MRS FUNKE ADEYEMI / SCHOOL FEES', 195_000);
    const text = w.outcome('c1').reasons.map((r) => reasonText(r, names(w)));
    expect(text).toContain('The sender, Funke Adeyemi, is a parent on record.');
    expect(text).toContain('The amount is Ayomide Adeyemi’s fees without the ₦60,000 for extras.');
  });

  it('describes part payments with the balance before and after', () => {
    expect(
      reasonText(
        {
          code: 'PART_PAYMENT',
          studentId: 'ayo',
          balanceBeforeKobo: 19_500_000 as never,
          balanceAfterKobo: 9_500_000 as never,
        },
        {
          student: () => 'Ayomide Adeyemi',
          className: () => '',
        },
      ),
    ).toBe('A part payment for Ayomide Adeyemi: their balance goes from ₦195,000 to ₦95,000.');
  });
});

describe('whatToCheck', () => {
  it.each([
    [
      'duplicate',
      (w: ReturnType<typeof world>) =>
        w
          .credit('a', 'NIP TRANSFER FROM FUNKE ADEYEMI / SCHOOL FEES', 195_000, {
            at: '2026-09-06T10:14:00',
          })
          .credit('b', 'NIP TRANSFER FROM FUNKE ADEYEMI / SCHOOL FEES', 195_000, {
            at: '2026-09-06T10:16:00',
          }),
      'b',
      'Same amount from the same sender 2 minutes apart. Check whether the parent paid twice.',
    ],
    [
      'non-fee',
      (w: ReturnType<typeof world>) =>
        w.credit('a', 'NIP TRANSFER FROM FUNKE ADEYEMI / UNIFORM AND BOOKS', 38_500),
      'a',
      'Looks like payment for uniform and books, not school fees.',
    ],
    [
      'company',
      (w: ReturnType<typeof world>) =>
        w.credit('a', 'TRF FROM HALLMARK LOGISTICS LTD / SCHOOL FEES PAYMENT', 195_000),
      'a',
      'Paid by a company with no child named. Ask which child it’s for.',
    ],
    [
      'mummy',
      (w: ReturnType<typeof world>) =>
        w.credit('a', 'NIP TRANSFER FROM FOLASADE BAKARE / MUMMY AYO', 100_000),
      'a',
      'Says “Mummy Ayo”, but the sender isn’t a parent on record. Check it’s for Ayomide Adeyemi.',
    ],
  ])('%s', (_label, build, id, sentence) => {
    const w = build(
      world()
        .family('f1', 'Funke Adeyemi')
        .student({ id: 'ayo', family: 'f1', first: 'Ayomide', last: 'Adeyemi', knownAs: ['Ayo'] }),
    );
    expect(whatToCheck(w.outcome(id), names(w))).toBe(sentence);
  });

  it('explains a short sibling payment', () => {
    const w = world()
      .family('okonkwo', 'Ikechukwu Okonkwo')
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
      })
      .credit('c1', 'NIP TRANSFER FROM IKECHUKWU OKONKWO / CHIDI AND ADA FEES', 345_000);
    expect(whatToCheck(w.outcome('c1'), names(w))).toBe(
      'For Chidiebere Okonkwo and Adaeze Okonkwo, but ₦45,000 short of their fees together. Check how to split it.',
    );
  });

  it('lists the children a cash deposit could be for', () => {
    const w = world()
      .student({ id: 'n1', family: 'a', first: 'Gift', last: 'Etim', cls: 'NUR2', fee: 170_000 })
      .student({ id: 'n2', family: 'b', first: 'Joel', last: 'Bassey', cls: 'NUR2', fee: 170_000 })
      .credit('c1', 'CASH DEP NUR 2', 170_000);
    expect(whatToCheck(w.outcome('c1'), names(w))).toBe(
      'Cash deposit marked Nursery 2 only. These Nursery 2 children have a balance that fits: Gift Etim, Joel Bassey.',
    );
  });

  it('is empty for an auto-matched payment', () => {
    const w = world()
      .family('f1', 'Funke Adeyemi')
      .student({ id: 'ayo', family: 'f1', first: 'Ayomide', last: 'Adeyemi' })
      .credit('a', 'NIP TRANSFER FROM FUNKE ADEYEMI / SCHOOL FEES', 195_000);
    expect(whatToCheck(w.outcome('a'), names(w))).toBe('');
  });
});

describe('confidenceWord', () => {
  it.each([
    [95, 'Very likely'],
    [85, 'Very likely'],
    [84, 'Possible'],
    [60, 'Possible'],
    [59, 'Unclear'],
    [0, 'Unclear'],
  ])('%d -> %s', (score, word) => {
    expect(confidenceWord(score)).toBe(word);
  });
});
