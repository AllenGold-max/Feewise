import ExcelJS from 'exceljs';
import { asLocalDate, toKobo, type E164 } from '@feewise/shared';
import { describe, expect, it } from 'vitest';
import { renderReportPdf } from '../../src/modules/reports/pdf/report-pdf';
import { buildSnapshot } from '../../src/modules/reports/snapshot';
import { buildDebtorWorkbook } from '../../src/modules/reports/xlsx/debtor-xlsx';

const k = (naira: number) => toKobo(naira * 100);
const debtor = (id: string, classId: string, familyId: string, expected: number, paid: number) => ({
  studentId: id,
  familyId,
  name: `Student ${id}`,
  classId,
  expectedKobo: k(expected),
  paidKobo: k(paid),
  lastPaymentOn: paid > 0 ? asLocalDate('2026-09-12') : null,
  phoneMasked: '0800 *** 0001',
  arrearsKobo: toKobo(0),
  discountLabel: null,
  hasOpenTransfer: false,
});

const snapshot = buildSnapshot({
  schoolName: 'Brookfield Academy',
  termLabel: 'First Term 2026/2027',
  asOf: asLocalDate('2026-09-30'),
  statementPeriod: { start: asLocalDate('2026-09-01'), end: asLocalDate('2026-09-30') },
  nextReportOn: asLocalDate('2026-10-14'),
  classes: [
    { id: 'p1', name: 'Primary 1', sortOrder: 3 },
    { id: 'p2', name: 'Primary 2', sortOrder: 4 },
  ],
  students: [
    debtor('a', 'p2', 'f1', 195_000, 0),
    debtor('b', 'p1', 'f1', 185_000, 85_000),
    debtor('c', 'p1', 'f2', 185_000, 185_000),
  ],
  credits: [
    { status: 'MATCHED', method: 'INSTALMENT', viaRememberedPayer: false, amountKobo: k(85_000) },
  ],
  toConfirm: [],
});

describe('report files', () => {
  it('draws an A4 PDF', async () => {
    const pdf = await renderReportPdf(snapshot);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.length).toBeLessThan(1_000_000);
    expect(pdf.toString('latin1')).toMatch(/\/MediaBox \[0 0 595\.\d+ 841\.\d+\]/);
    // One embedded font per face (Inter ×3, Fraunces), not one per ₦ amount.
    const fonts = new Set(pdf.toString('latin1').match(/\/BaseFont \/[A-Z]{6}\+[\w-]+/g));
    expect(fonts.size).toBeLessThanOrEqual(4);
  }, 180_000);

  it('writes the who-still-owes workbook: all classes in class order, then one sheet per class, with full numbers', async () => {
    const contacts = new Map([
      [
        'f1',
        {
          guardians: [
            { fullName: 'Ngozi Okafor', relationship: 'Mother', phone: '+2348000000001' as E164 },
          ],
        },
      ],
    ]);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load((await buildDebtorWorkbook(snapshot, contacts)) as unknown as ArrayBuffer);
    expect(book.worksheets.map((w) => w.name)).toEqual(['All classes', 'Primary 1', 'Primary 2']);

    const all = book.getWorksheet('All classes')!;
    expect(all.getRow(3).values).toEqual([
      undefined,
      'Student',
      'Class',
      'Expected (₦)',
      'Paid (₦)',
      'Balance (₦)',
      'Last payment',
      'Parent or guardian',
      'Phone',
    ]);
    expect(all.getRow(4).values).toEqual([
      undefined,
      'Student b',
      'Primary 1',
      185_000,
      85_000,
      100_000,
      '12 September 2026',
      'Ngozi Okafor',
      '0800 000 0001',
    ]);
    expect(all.getRow(5).getCell(1).value).toBe('Student a');
    expect(all.getRow(6).getCell(5).value).toBe(295_000);
    expect(all.views[0]).toMatchObject({ state: 'frozen', ySplit: 3 });
  });
});
