import type { StatementMapping } from '@feewise/shared';
import { describe, expect, it } from 'vitest';
import { emptyForm, formFromMapping, mappingFromForm } from './mapping-form';

const gtbank: StatementMapping = {
  headerRowIndex: 10,
  date: 0,
  valueDate: 1,
  narration: 7,
  amounts: { style: 'SPLIT', credit: 4, debit: 3 },
  sender: null,
  reference: 2,
  balance: 5,
  dateFormat: 'DD-MMM-YYYY',
};

describe('mapping form', () => {
  it('round-trips a suggested mapping', () => {
    expect(mappingFromForm(formFromMapping(gtbank))).toEqual(gtbank);
  });

  it('round-trips signed and CR/DR styles', () => {
    const signed: StatementMapping = { ...gtbank, amounts: { style: 'SIGNED', amount: 4 } };
    const typed: StatementMapping = {
      ...gtbank,
      amounts: { style: 'TYPE', amount: 4, type: 3, creditMarkers: ['CR', 'C', 'CREDIT'] },
    };
    expect(mappingFromForm(formFromMapping(signed))).toEqual(signed);
    expect(mappingFromForm(formFromMapping(typed))).toEqual(typed);
  });

  it('is incomplete until the date, description and money-in columns are chosen', () => {
    const form = emptyForm(10);
    expect(mappingFromForm(form)).toBeNull();
    expect(mappingFromForm({ ...form, date: 0, narration: 7 })).toBeNull();
    expect(mappingFromForm({ ...form, date: 0, narration: 7, credit: 4 })).toMatchObject({
      amounts: { style: 'SPLIT', credit: 4, debit: null },
    });
    expect(
      mappingFromForm({ ...form, date: 0, narration: 7, style: 'TYPE', amount: 4 }),
    ).toBeNull();
  });
});
