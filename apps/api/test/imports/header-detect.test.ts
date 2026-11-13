import { generateBrookfield, statementToCsv, statementToXlsx } from '@feewise/fixtures';
import { describe, expect, it } from 'vitest';
import { detectHeaderRow, headerSignature } from '../../src/modules/imports/reading/header-detect';
import { readTable } from '../../src/modules/imports/reading/readers';

const fx = generateBrookfield();

describe('detectHeaderRow (statements)', () => {
  it('finds the header under the GTBank preamble, in both CSV and XLSX', async () => {
    const csv = await readTable(Buffer.from(statementToCsv(fx.school.name, fx.september)));
    const xlsx = await readTable(await statementToXlsx(fx.school.name, fx.september));
    expect(detectHeaderRow(csv, 'STATEMENT')).toBe(10);
    expect(detectHeaderRow(xlsx, 'STATEMENT')).toBe(10);
  });

  it('gives the CSV and XLSX exports the same layout signature, so one mapping serves both', async () => {
    const csv = await readTable(Buffer.from(statementToCsv(fx.school.name, fx.september)));
    const xlsx = await readTable(await statementToXlsx(fx.school.name, fx.september));
    expect(headerSignature(csv.rows[10]!)).toBe(headerSignature(xlsx.rows[10]!));
    expect(headerSignature(csv.rows[10]!)).toMatch(/^[0-9a-f]{32}$/);
  });

  it.each([
    [['Posted Date', 'Value Date', 'Description', 'Debit', 'Credit', 'Balance']],
    [['DATE POSTED', 'VALUE DATE', 'DESCRIPTION', 'DEBIT', 'CREDIT', 'BALANCE']],
    [['Tran Date', 'Narration', 'Amount', 'Dr/Cr', 'Balance']],
    [['Transaction Date', 'Transaction Details', 'Money In', 'Money Out', 'Running Balance']],
  ])('recognises other banks’ layouts: %j', (header) => {
    const table = {
      rows: [['Statement of account'], [], header, ['01/09/2026', 'x', '1', '2', '3']],
    };
    expect(detectHeaderRow(table, 'STATEMENT')).toBe(2);
  });

  it('returns null when nothing looks like a statement header', () => {
    expect(detectHeaderRow({ rows: [['Hello'], ['a', 'b', 'c']] }, 'STATEMENT')).toBeNull();
    expect(
      detectHeaderRow({ rows: [['Student ID', 'First Name', 'Surname', 'Class']] }, 'STATEMENT'),
    ).toBeNull();
  });

  it('only looks at the first 30 rows', () => {
    const rows = [
      ...Array.from({ length: 30 }, () => ['note']),
      ['Date', 'Narration', 'Credit', 'Debit', 'Balance'],
    ];
    expect(detectHeaderRow({ rows }, 'STATEMENT')).toBeNull();
  });
});

describe('detectHeaderRow (student lists)', () => {
  it('finds a roster header', () => {
    const rows = [
      ['Brookfield Academy students'],
      [
        'Student ID',
        'First Name',
        'Middle Name',
        'Surname',
        'Class',
        'Parent/Guardian 1',
        'Phone 1',
      ],
    ];
    expect(detectHeaderRow({ rows }, 'ROSTER')).toBe(1);
  });
});

describe('headerSignature', () => {
  it('ignores case, spacing, punctuation and empty trailing cells', () => {
    expect(headerSignature(['Trans. Date', 'Remarks', ''])).toBe(
      headerSignature(['trans date', ' REMARKS ']),
    );
  });

  it('changes when the columns change', () => {
    expect(headerSignature(['Date', 'Remarks'])).not.toBe(headerSignature(['Date', 'Narration']));
    expect(headerSignature(['Date', 'Remarks'])).not.toBe(headerSignature(['Remarks', 'Date']));
  });
});
