import { generateBrookfield } from '@feewise/fixtures';
import { describe, expect, it } from 'vitest';
import { readNarration } from '../../src/normalise/sender';

describe('readNarration', () => {
  it.each([
    ['NIP TRANSFER FROM FOLASADE BAKARE / MUMMY TOBI', 'FOLASADE BAKARE', 'MUMMY TOBI', 'TRANSFER'],
    [
      'TRF FROM HALLMARK LOGISTICS LTD / SCHOOL FEES PAYMENT',
      'HALLMARK LOGISTICS LTD',
      'SCHOOL FEES PAYMENT',
      'TRANSFER',
    ],
    ['NIP/MRS RONKE FAGBEMI/SCHOOL FEES', 'MRS RONKE FAGBEMI', 'SCHOOL FEES', 'TRANSFER'],
    ['NIP/ADEYEMI SEGUN/BFA/2023/0142 FEES', 'ADEYEMI SEGUN', 'BFA/2023/0142 FEES', 'TRANSFER'],
    [
      'CASH DEPOSIT BY FUNKE OKAFOR FOR CHIOMA OKAFOR PRY 3',
      'FUNKE OKAFOR',
      'CHIOMA OKAFOR PRY 3',
      'CASH',
    ],
    ['CASH DEP NUR 2', null, 'NUR 2', 'CASH'],
    ['MOB TRF FROM TUNDE BELLO - FEES FOR SEUN', 'TUNDE BELLO', 'FEES FOR SEUN', 'TRANSFER'],
    // The school's own name stays in `rest`; the engine strips it (it knows the school, this function doesn't).
    [
      'TRANSFER FROM CHIDI EZE TO BROOKFIELD ACADEMY FEES',
      'CHIDI EZE',
      'BROOKFIELD ACADEMY FEES',
      'TRANSFER',
    ],
    ['POS PURCHASE - SHOPRITE LEKKI', null, 'POS PURCHASE - SHOPRITE LEKKI', 'POS'],
    ['SCHOOL FEES FOR ADA', null, 'SCHOOL FEES FOR ADA', 'OTHER'],
  ] as const)('reads %j', (narration, sender, rest, channel) => {
    expect(readNarration(narration)).toEqual({ sender, rest, channel });
  });

  it('collapses spaces and is case-insensitive', () => {
    expect(readNarration('  nip transfer from  Folasade   Bakare /  mummy tobi ')).toEqual({
      sender: 'FOLASADE BAKARE',
      rest: 'MUMMY TOBI',
      channel: 'TRANSFER',
    });
  });

  it('finds the same sender and channel the Brookfield generator wrote, for every credit', () => {
    const fx = generateBrookfield();
    for (const statement of [fx.september, fx.october]) {
      for (const entry of statement.answerKey) {
        const row = statement.rows.find((r) => r.ref === entry.rowRef)!;
        const read = readNarration(row.remarks);
        expect({ ref: row.ref, sender: read.sender, channel: read.channel }).toEqual({
          ref: row.ref,
          sender: entry.sender,
          channel: row.channel,
        });
      }
    }
  });
});
