import { describe, expect, it } from 'vitest';
import { aliasesToRemember, methodForDecision } from '../../src/modules/review/remember';

const tobi = { studentId: 's-tobi', familyId: 'f-akinola' };
const chidi = { studentId: 's-chidi', familyId: 'f-okonkwo' };
const ada = { studentId: 's-ada', familyId: 'f-okonkwo' };
const other = { studentId: 's-x', familyId: 'f-other' };

describe('aliasesToRemember', () => {
  it('remembers the sender and a "Mummy X" phrase for one child', () => {
    expect(
      aliasesToRemember(
        {
          narration: 'NIP TRANSFER FROM FOLASADE BAKARE / MUMMY TOBI',
          senderName: 'FOLASADE BAKARE',
        },
        [tobi],
      ),
    ).toEqual([
      { kind: 'SENDER', text: 'FOLASADE BAKARE', familyId: 'f-akinola', studentId: 's-tobi' },
      { kind: 'NARRATION_PHRASE', text: 'MUMMY TOBI', familyId: 'f-akinola', studentId: 's-tobi' },
    ]);
  });

  it('strips titles from the sender', () => {
    expect(
      aliasesToRemember(
        { narration: 'NIP/MRS RONKE FAGBEMI/SCHOOL FEES', senderName: 'MRS RONKE FAGBEMI' },
        [tobi],
      ),
    ).toEqual([
      { kind: 'SENDER', text: 'RONKE FAGBEMI', familyId: 'f-akinola', studentId: 's-tobi' },
    ]);
  });

  it('remembers a payer for the family when the payment covered several of its children', () => {
    expect(
      aliasesToRemember(
        {
          narration: 'NIP TRANSFER FROM IKECHUKWU OKONKWO / CHIDI AND ADA FEES',
          senderName: 'IKECHUKWU OKONKWO',
        },
        [chidi, ada],
      ),
    ).toEqual([
      { kind: 'SENDER', text: 'IKECHUKWU OKONKWO', familyId: 'f-okonkwo', studentId: null },
    ]);
  });

  it('remembers a company too, for the child it named', () => {
    expect(
      aliasesToRemember(
        {
          narration: 'TRF FROM HALLMARK LOGISTICS LTD / SCHOOL FEES PAYMENT',
          senderName: 'HALLMARK LOGISTICS LTD',
        },
        [tobi],
      ),
    ).toEqual([
      {
        kind: 'SENDER',
        text: 'HALLMARK LOGISTICS LTD',
        familyId: 'f-akinola',
        studentId: 's-tobi',
      },
    ]);
  });

  it('remembers nothing when the payment went to more than one family, or there is no sender', () => {
    expect(
      aliasesToRemember(
        { narration: 'TRF FROM ADEBAYO M A / ADEBAYO SCHOOL FEES', senderName: 'ADEBAYO M A' },
        [tobi, other],
      ),
    ).toEqual([]);
    expect(aliasesToRemember({ narration: 'CASH DEP NUR 2', senderName: null }, [tobi])).toEqual(
      [],
    );
  });

  it('does not remember a sender that is only initials', () => {
    expect(
      aliasesToRemember({ narration: 'TRF FROM A B / FEES', senderName: 'A B' }, [tobi]),
    ).toEqual([]);
  });
});

describe('methodForDecision', () => {
  it('labels a confirmed decision the way the engine would', () => {
    expect(methodForDecision([{ amountKobo: 100, expectedKobo: 100, paidBeforeKobo: 0 }])).toBe(
      'DIRECT',
    );
    expect(methodForDecision([{ amountKobo: 50, expectedKobo: 100, paidBeforeKobo: 0 }])).toBe(
      'INSTALMENT',
    );
    expect(methodForDecision([{ amountKobo: 50, expectedKobo: 100, paidBeforeKobo: 50 }])).toBe(
      'INSTALMENT',
    );
    expect(
      methodForDecision([
        { amountKobo: 1, expectedKobo: 1, paidBeforeKobo: 0 },
        { amountKobo: 1, expectedKobo: 1, paidBeforeKobo: 0 },
      ]),
    ).toBe('SIBLING');
  });
});
