import { generateBrookfield, statementToCsv, statementToXlsx } from '@feewise/fixtures';
import type { StatementMapping } from '@feewise/shared';
import { describe, expect, it } from 'vitest';
import { readTable, type RawTable } from '../../src/modules/imports/reading/readers';
import { applyMapping, suggestMapping } from '../../src/modules/imports/statement-mapping';

const fx = generateBrookfield();
const sept = fx.september;
const credits = sept.rows.filter((r) => r.creditKobo !== null);
const debits = sept.rows.filter((r) => r.debitKobo !== null);
const senderByRef = new Map(sept.answerKey.map((e) => [e.rowRef, e.sender]));

const gtbank = (dateFormat: StatementMapping['dateFormat']): StatementMapping => ({
  headerRowIndex: 10,
  date: 0,
  valueDate: 1,
  narration: 7,
  amounts: { style: 'SPLIT', credit: 4, debit: 3 },
  sender: null,
  reference: 2,
  balance: 5,
  dateFormat,
});

describe('suggestMapping', () => {
  it('reads the GTBank layout from its column names and dates', async () => {
    const csv = await readTable(Buffer.from(statementToCsv(fx.school.name, sept)));
    expect(suggestMapping(csv, 10)).toEqual({
      mapping: gtbank('DD-MMM-YYYY'),
      dateAmbiguous: false,
    });
    const xlsx = await readTable(await statementToXlsx(fx.school.name, sept));
    expect(suggestMapping(xlsx, 10)).toEqual({
      mapping: gtbank('YYYY-MM-DD'),
      dateAmbiguous: false,
    });
  });

  it('spots a single amount column with a CR/DR column', () => {
    const table: RawTable = {
      rows: [
        ['Tran Date', 'Narration', 'Amount', 'Dr/Cr', 'Balance'],
        ['01/09/2026', 'FEES', '1,000.00', 'CR', '5,000.00'],
      ],
    };
    expect(suggestMapping(table, 0)?.mapping.amounts).toEqual({
      style: 'TYPE',
      amount: 2,
      type: 3,
      creditMarkers: ['CR', 'C', 'CREDIT'],
    });
  });

  it('treats a lone amount column as signed', () => {
    const table: RawTable = {
      rows: [
        ['Date', 'Description', 'Amount'],
        ['2026-09-01', 'FEES', '-500'],
      ],
    };
    expect(suggestMapping(table, 0)?.mapping.amounts).toEqual({ style: 'SIGNED', amount: 2 });
  });

  it('returns null when it cannot find a date, narration and amount', () => {
    expect(
      suggestMapping(
        {
          rows: [
            ['Foo', 'Bar'],
            ['1', '2'],
          ],
        },
        0,
      ),
    ).toBeNull();
  });
});

describe('applyMapping on the Brookfield statement', () => {
  it.each(['CSV', 'XLSX'] as const)(
    'turns the %s export into the 247 credits, exactly as generated',
    async (kind) => {
      const table =
        kind === 'CSV'
          ? await readTable(Buffer.from(statementToCsv(fx.school.name, sept)))
          : await readTable(await statementToXlsx(fx.school.name, sept));
      const result = applyMapping(table, gtbank(kind === 'CSV' ? 'DD-MMM-YYYY' : 'YYYY-MM-DD'));

      expect(result.credits).toHaveLength(247);
      expect(result.debitCount).toBe(debits.length);
      expect(result.skipped).toEqual([]);
      expect(result.periodStart).toBe('2026-09-01');
      expect(result.periodEnd).toBe('2026-09-30');
      expect(result.hasTimes).toBe(true);

      result.credits.forEach((c, i) => {
        const row = credits[i]!;
        expect(c).toEqual({
          rowNumber: expect.any(Number),
          valueDate: row.valueDate,
          postedAt: new Date(row.postedAt).toISOString(),
          amountKobo: row.creditKobo,
          narration: row.remarks,
          senderName: senderByRef.get(row.ref) ?? null,
          reference: row.reference,
          channel: row.channel,
        });
      });
      expect(result.credits[0]!.rowNumber).toBe(12); // 1-based, as the bursar sees it in Excel
    },
  );
});

describe('applyMapping row by row', () => {
  const header = ['Date', 'Narration', 'Credit', 'Debit', 'Sender'];
  const mapping: StatementMapping = {
    headerRowIndex: 0,
    date: 0,
    valueDate: null,
    narration: 1,
    amounts: { style: 'SPLIT', credit: 2, debit: 3 },
    sender: 4,
    reference: null,
    balance: null,
    dateFormat: 'DD/MM/YYYY',
  };

  it('explains every row it cannot use, and counts debits separately', () => {
    const result = applyMapping(
      {
        rows: [
          header,
          ['01/09/2026', 'FEES TOBI', '1,000.00', '', 'FOLASADE BAKARE'],
          ['', 'Opening balance', '', '', ''],
          ['31/09/2026', 'FEES', '1,000.00', '', ''],
          ['02/09/2026', 'FEES', '', '', ''],
          ['02/09/2026', 'FEES', 'abc', '', ''],
          ['02/09/2026', 'ODD', '1,000.00', '500.00', ''],
          ['03/09/2026', 'SALARY', '', '9,000.00', ''],
          [],
          ['Total', '', '1,000.00', '9,000.00'],
        ],
      },
      mapping,
    );
    expect(result.credits.map((c) => [c.rowNumber, c.amountKobo, c.senderName])).toEqual([
      [2, 100_000, 'FOLASADE BAKARE'],
    ]);
    expect(result.debitCount).toBe(1);
    expect(result.skipped).toEqual([
      { reason: 'NO_DATE', count: 1, rowNumbers: [3] },
      { reason: 'BAD_DATE', count: 2, rowNumbers: [4, 10] },
      { reason: 'NO_AMOUNT', count: 1, rowNumbers: [5] },
      { reason: 'BAD_AMOUNT', count: 1, rowNumbers: [6] },
      { reason: 'BOTH_AMOUNTS', count: 1, rowNumbers: [7] },
    ]);
    expect(result.hasTimes).toBe(false);
    expect(result.credits[0]!.postedAt).toBeNull();
  });

  it('reads signed amounts and CR/DR columns', () => {
    const signed = applyMapping(
      {
        rows: [
          ['Date', 'Narration', 'Amount'],
          ['01/09/2026', 'FEES', '5,000.00'],
          ['01/09/2026', 'CHARGES', '-50.00'],
        ],
      },
      { ...mapping, amounts: { style: 'SIGNED', amount: 2 }, sender: null },
    );
    expect(signed.credits.map((c) => c.amountKobo)).toEqual([500_000]);
    expect(signed.debitCount).toBe(1);

    const typed = applyMapping(
      {
        rows: [
          ['Date', 'Narration', 'Amount', 'Type'],
          ['01/09/2026', 'FEES', '5,000.00', 'Cr'],
          ['01/09/2026', 'CHARGES', '50.00', 'DR'],
          ['01/09/2026', 'X', '1.00', '?'],
        ],
      },
      {
        ...mapping,
        amounts: { style: 'TYPE', amount: 2, type: 3, creditMarkers: ['CR', 'CREDIT'] },
        sender: null,
      },
    );
    expect(typed.credits.map((c) => c.amountKobo)).toEqual([500_000]);
    expect(typed.debitCount).toBe(1);
    expect(typed.skipped).toEqual([{ reason: 'BAD_TYPE', count: 1, rowNumbers: [4] }]);
  });

  it('keeps only the first few row numbers per reason', () => {
    const rows = [header, ...Array.from({ length: 12 }, () => ['', 'x', '1.00'])];
    const result = applyMapping({ rows }, mapping);
    expect(result.skipped).toEqual([{ reason: 'NO_DATE', count: 12, rowNumbers: [2, 3, 4, 5, 6] }]);
  });

  it('falls back to the narration for the sender when there is no sender column', () => {
    const result = applyMapping(
      {
        rows: [
          header,
          ['01/09/2026', 'NIP TRANSFER FROM FOLASADE BAKARE / MUMMY TOBI', '1,000.00'],
        ],
      },
      { ...mapping, sender: null },
    );
    expect(result.credits[0]!.senderName).toBe('FOLASADE BAKARE');
  });
});
