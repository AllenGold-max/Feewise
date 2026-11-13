import ExcelJS from 'exceljs';
import { formatLongDate, formatPhone, type DebtorRow, type ReportSnapshot } from '@feewise/shared';
import type { FamilyContact } from '../report-data';

// The "who still owes" list for class teachers (PLAN.md §8): one sheet for the whole school, one per class.
// Full phone numbers, because teachers call parents; that's why downloading it is restricted and audited.

const HEADERS = [
  'Student',
  'Class',
  'Expected (₦)',
  'Paid (₦)',
  'Balance (₦)',
  'Last payment',
  'Parent or guardian',
  'Phone',
];
const WIDTHS = [28, 14, 15, 15, 15, 16, 28, 16];
const NAIRA = '"₦"#,##0;-"₦"#,##0';

// Spreadsheet cells hold naira; kobo stay exact everywhere else.
const naira = (kobo: number) => kobo / 100;

export async function buildDebtorWorkbook(
  snapshot: ReportSnapshot,
  contacts: Map<string, FamilyContact>,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Feewise';
  workbook.title = `Who still owes: ${snapshot.schoolName}, ${snapshot.termLabel}`;

  const byClass = [...snapshot.debtors].sort(
    (a, b) =>
      a.classSortOrder - b.classSortOrder ||
      b.balanceKobo - a.balanceKobo ||
      a.name.localeCompare(b.name),
  );
  addSheet(workbook, 'All classes', 'all classes', byClass, snapshot, contacts);

  for (const className of new Set(byClass.map((d) => d.className))) {
    addSheet(
      workbook,
      className,
      className,
      byClass.filter((d) => d.className === className),
      snapshot,
      contacts,
    );
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function addSheet(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  heading: string,
  rows: DebtorRow[],
  s: ReportSnapshot,
  contacts: Map<string, FamilyContact>,
) {
  const sheet = workbook.addWorksheet(safeSheetName(sheetName, workbook), {
    views: [{ state: 'frozen', ySplit: 3 }],
  });
  sheet.columns = WIDTHS.map((width) => ({ width }));

  sheet.getCell('A1').value = `${s.schoolName}: who still owes, ${heading}`;
  sheet.getCell('A1').font = { bold: true, size: 14 };
  sheet.getCell('A2').value =
    `${s.termLabel} · as of ${formatLongDate(s.asOf)} · contains parents’ personal data, share only with school staff`;
  sheet.getCell('A2').font = { italic: true, color: { argb: 'FF5B6B70' } };

  const header = sheet.getRow(3);
  header.values = HEADERS;
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6DFD3' } };
    cell.border = { bottom: { style: 'thin' } };
  });

  for (const d of rows) {
    const guardian = contactFor(contacts.get(d.familyId));
    const row = sheet.addRow([
      d.name,
      d.className,
      naira(d.expectedKobo),
      naira(d.paidKobo),
      naira(d.balanceKobo),
      d.lastPaymentOn ? formatLongDate(d.lastPaymentOn) : '',
      guardian?.fullName ?? '',
      guardian?.phone ? formatPhone(guardian.phone) : '',
    ]);
    for (const col of [3, 4, 5]) row.getCell(col).numFmt = NAIRA;
  }

  const total = sheet.addRow([
    'Total',
    '',
    null,
    null,
    naira(rows.reduce((sum, d) => sum + d.balanceKobo, 0)),
  ]);
  total.font = { bold: true };
  total.getCell(5).numFmt = NAIRA;
  total.getCell(1).border = { top: { style: 'thin' } };
  total.getCell(5).border = { top: { style: 'thin' } };
  sheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: HEADERS.length } };
  sheet.pageSetup = {
    paperSize: 9,
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: '3:3',
  };
}

function contactFor(contact: FamilyContact | undefined) {
  return contact?.guardians.find((g) => g.phone) ?? contact?.guardians[0] ?? null;
}

/** Excel sheet names: at most 31 characters, none of []:*?/\, and unique. */
function safeSheetName(name: string, workbook: ExcelJS.Workbook): string {
  const base = name.replace(/[[\]:*?/\\]/g, '-').slice(0, 31) || 'Sheet';
  let candidate = base;
  for (let n = 2; workbook.getWorksheet(candidate); n++) candidate = `${base.slice(0, 28)} ${n}`;
  return candidate;
}
