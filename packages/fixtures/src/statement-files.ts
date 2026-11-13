import { formatNaira, type Kobo } from '@feewise/shared';
import ExcelJS from 'exceljs';
import type { FixtureStatement, StatementRow } from './brookfield';

// Writes a statement the way a GTBank export looks: a few preamble rows, then the table.
// The importer (Phase 2) has to find the header row and map these columns.

const HEADER = [
  'Trans. Date',
  'Value. Date',
  'Reference',
  'Debits',
  'Credits',
  'Balance',
  'Originating Branch',
  'Remarks',
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ACCOUNT_NUMBER = '0123456789'; // made up

const amount = (kobo: Kobo) => formatNaira(kobo, { kobo: true }).replace('₦', '');
const bankDate = (ymd: string) =>
  `${ymd.slice(8, 10)}-${MONTHS[Number(ymd.slice(5, 7)) - 1]}-${ymd.slice(0, 4)}`;
const bankDateTime = (postedAt: string) =>
  `${bankDate(postedAt.slice(0, 10))} ${postedAt.slice(11, 19)}`;
const branch = (row: StatementRow) =>
  row.channel === 'CASH' ? 'LEKKI PHASE 1 BRANCH' : 'E-CHANNELS';

function preamble(schoolName: string, statement: FixtureStatement): string[][] {
  return [
    ['GUARANTY TRUST BANK PLC'],
    ['CUSTOMER ACCOUNT STATEMENT'],
    [],
    ['Account Name:', schoolName.toUpperCase()],
    ['Account Number:', ACCOUNT_NUMBER],
    ['Currency:', 'NGN'],
    [
      'Statement Period:',
      `${bankDate(statement.period.start)} To ${bankDate(statement.period.end)}`,
    ],
    ['Opening Balance:', amount(statement.openingBalanceKobo)],
    ['Closing Balance:', amount(statement.closingBalanceKobo)],
    [],
  ];
}

export function statementToCsv(schoolName: string, statement: FixtureStatement): string {
  const lines = [
    ...preamble(schoolName, statement),
    HEADER,
    ...statement.rows.map((r) => [
      bankDateTime(r.postedAt),
      bankDate(r.valueDate),
      r.reference,
      r.debitKobo === null ? '' : amount(r.debitKobo),
      r.creditKobo === null ? '' : amount(r.creditKobo),
      amount(r.balanceKobo),
      branch(r),
      r.remarks,
    ]),
  ];
  return lines.map((cells) => cells.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export async function statementToXlsx(
  schoolName: string,
  statement: FixtureStatement,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Statement');
  for (const cells of preamble(schoolName, statement)) sheet.addRow(cells);
  sheet.addRow(HEADER).font = { bold: true };

  for (const r of statement.rows) {
    // Excel dates have no time zone: store the Lagos wall-clock time so the cell shows what the bank printed.
    // Banks export amounts as numbers in naira; the importer converts them back to kobo.
    const row = sheet.addRow([
      new Date(`${r.postedAt.slice(0, 19)}Z`),
      new Date(`${r.valueDate}T00:00:00Z`),
      r.reference,
      r.debitKobo === null ? null : r.debitKobo / 100,
      r.creditKobo === null ? null : r.creditKobo / 100,
      r.balanceKobo / 100,
      branch(r),
      r.remarks,
    ]);
    row.getCell(1).numFmt = 'dd-mmm-yyyy hh:mm:ss';
    row.getCell(2).numFmt = 'dd-mmm-yyyy';
    for (const col of [4, 5, 6]) row.getCell(col).numFmt = '#,##0.00';
  }
  sheet.columns.forEach((column, i) => (column.width = [22, 14, 22, 16, 16, 18, 22, 70][i] ?? 14));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
