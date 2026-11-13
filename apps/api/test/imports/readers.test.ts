import { generateBrookfield, statementToCsv, statementToXlsx } from '@feewise/fixtures';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  detectFileKind,
  readTable,
  UnsupportedFileError,
} from '../../src/modules/imports/reading/readers';

const fx = generateBrookfield();
const csv = Buffer.from(statementToCsv(fx.school.name, fx.september));

describe('detectFileKind', () => {
  it('goes by the first bytes, not the file name', async () => {
    expect(detectFileKind(csv)).toBe('CSV');
    expect(detectFileKind(await statementToXlsx(fx.school.name, fx.september))).toBe('XLSX');
    expect(detectFileKind(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))).toBe(
      'XLS',
    );
    expect(detectFileKind(Buffer.from('%PDF-1.7\n'))).toBe('PDF');
    expect(detectFileKind(Buffer.from([0x00, 0x01, 0x02, 0x03]))).toBe('UNKNOWN');
    expect(detectFileKind(Buffer.alloc(0))).toBe('UNKNOWN');
  });
});

describe('readTable: CSV', () => {
  it('reads every line of the Brookfield statement, preamble included', async () => {
    const table = await readTable(csv);
    expect(table.rows).toHaveLength(11 + fx.september.rows.length);
    expect(table.rows[0]![0]).toBe('GUARANTY TRUST BANK PLC');
    expect(table.rows[10]).toEqual([
      'Trans. Date',
      'Value. Date',
      'Reference',
      'Debits',
      'Credits',
      'Balance',
      'Originating Branch',
      'Remarks',
    ]);
    expect(table.rows[11]![4]).toBe('305,000.00');
  });

  it('handles a byte-order mark, quoted commas, semicolons and Windows-1252 text', async () => {
    const bom = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('Date,Narration\r\n01/09/2026,"FEES, TOBI"\r\n'),
    ]);
    expect((await readTable(bom)).rows).toEqual([
      ['Date', 'Narration'],
      ['01/09/2026', 'FEES, TOBI'],
    ]);
    expect((await readTable(Buffer.from('Date;Amount\n01/09/2026;1.000,00\n'))).rows[1]).toEqual([
      '01/09/2026',
      '1.000,00',
    ]);
    const cp1252 = Buffer.from([...Buffer.from('Remarks\r\nCAF'), 0xc9, ...Buffer.from('\r\n')]);
    expect((await readTable(cp1252)).rows[1]).toEqual(['CAFÉ']);
  });

  it('drops completely blank lines at the end', async () => {
    expect((await readTable(Buffer.from('a,b\r\n1,2\r\n\r\n,\r\n'))).rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('readTable: XLSX', () => {
  it('reads the same table as the CSV, with dates as wall-clock text and exact numbers', async () => {
    const table = await readTable(await statementToXlsx(fx.school.name, fx.september));
    expect(table.rows).toHaveLength(11 + fx.september.rows.length);
    expect(table.rows[10]![7]).toBe('Remarks');
    const first = table.rows[11]!;
    expect(first[0]).toBe('2026-09-01 07:25:44');
    expect(first[1]).toBe('2026-09-01 00:00:00');
    expect(first[4]).toBe('305000');
    expect(first[7]).toBe(fx.september.rows[0]!.remarks);
    const withKobo = table.rows.find((r) => r[5]?.includes('.'));
    expect(withKobo?.[5]).toMatch(/^\d+\.\d{1,2}$/);
  });

  it('reads the busiest sheet, and rich text and formula results as text', async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Cover').addRow(['Statement for Brookfield']);
    const sheet = workbook.addWorksheet('Transactions');
    sheet.addRow(['Date', 'Narration', 'Credit']);
    sheet.addRow([
      new Date('2026-09-01T00:00:00Z'),
      { richText: [{ text: 'FEES ' }, { text: 'TOBI' }] },
      { formula: '100+85', result: 185 },
    ]);
    sheet.addRow([new Date('2026-09-02T00:00:00Z'), 'FEES ADA', 0.1 + 0.2]);
    const table = await readTable(Buffer.from(await workbook.xlsx.writeBuffer()));
    expect(table.rows).toEqual([
      ['Date', 'Narration', 'Credit'],
      ['2026-09-01 00:00:00', 'FEES TOBI', '185'],
      ['2026-09-02 00:00:00', 'FEES ADA', '0.3'],
    ]);
  });
});

describe('readTable: unsupported files', () => {
  it.each([
    [Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), 'XLS'],
    [Buffer.from('%PDF-1.7\n'), 'PDF'],
    [Buffer.from([0x00, 0x01, 0x02]), 'UNKNOWN'],
  ])('refuses with a reason the UI can explain', async (buffer, kind) => {
    await expect(readTable(buffer)).rejects.toMatchObject({ kind });
    await expect(readTable(buffer)).rejects.toBeInstanceOf(UnsupportedFileError);
  });
});
