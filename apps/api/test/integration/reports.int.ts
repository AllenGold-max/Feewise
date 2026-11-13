import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { statementToXlsx, type BrookfieldFixture } from '@feewise/fixtures';
import { asLocalDate } from '@feewise/shared';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/core/audit/audit.service';
import type { Env } from '../../src/core/env';
import { LocalDiskBlobStore } from '../../src/core/files/blob-store';
import { FileStore } from '../../src/core/files/file-store';
import type { PrismaService } from '../../src/core/prisma.service';
import { runWithContext } from '../../src/core/request-context';
import { createTenantClient } from '../../src/core/tenant/tenant-db';
import { seedBrookfield } from '../../src/dev/seed-brookfield';
import { StatementImportService } from '../../src/modules/imports/statement-import.service';
import { StatementImporter } from '../../src/modules/imports/statement-importer';
import { MatchService } from '../../src/modules/matching/match.service';
import { TransfersService } from '../../src/modules/matching/transfers.service';
import { ReportDataLoader } from '../../src/modules/reports/report-data';
import { ReportsService, type GenerateReportJob } from '../../src/modules/reports/reports.service';
import { ReviewService } from '../../src/modules/review/review.service';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const root = mkdtempSync(join(tmpdir(), 'feewise-reports-'));
const fieldKey = randomBytes(32);
const db = createTenantClient(prisma);
const audit = new AuditService(prisma as unknown as PrismaService);
const files = new FileStore(db, new LocalDiskBlobStore(root), randomBytes(32));
const noQueue = { add: async () => undefined };
const imports = new StatementImportService(db, files, audit, noQueue);
const importer = new StatementImporter(db, files, audit);
const matching = new MatchService(db, audit, noQueue);
const transfers = new TransfersService(db, audit);
const review = new ReviewService(db, audit, noQueue);
const reportJobs: GenerateReportJob[] = [];
const reports = new ReportsService(
  db,
  new ReportDataLoader(db, { FIELD_ENCRYPTION_KEY: fieldKey.toString('base64') } as Env),
  files,
  audit,
  { add: async (_name: string, data: GenerateReportJob) => void reportJobs.push(data) },
);

let fx: BrookfieldFixture;
let schoolId: string;
let termId: string;
const as = <T>(fn: () => PromiseLike<T>) =>
  runWithContext(
    { requestId: 'int-test', userId: null, role: 'OPERATOR', schoolId, platformRole: null },
    async () => await fn(),
  );

async function makeReport(body: Parameters<ReportsService['request']>[0] = {}) {
  const requested = await as(() => reports.request(body));
  const job = reportJobs.at(-1)!;
  expect(job).toEqual({ schoolId, reportId: requested.id, userId: null });
  await as(() => reports.generate(job.reportId));
  return as(() => reports.detail(requested.id));
}

beforeAll(async () => {
  const seeded = await seedBrookfield(
    prisma,
    { fieldKey, hashKey: randomBytes(32) },
    { reset: true },
  );
  fx = seeded.fixture;
  schoolId = seeded.schoolId;
  termId = (await prisma.term.findFirstOrThrow({ where: { schoolId } })).id;
  await as(async () => {
    const detail = await imports.upload(await statementToXlsx(fx.school.name, fx.september));
    await imports.confirm(detail.id, {
      mapping: detail.suggestedMapping!,
      bankName: 'GTBank',
      remember: true,
    });
    await importer.run(detail.id);
  });
  await as(() => matching.run(termId, { fromScratch: false, triggeredById: null }));
}, 300_000);

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { schoolId } });
  await prisma.school.deleteMany({ where: { slug: 'brookfield-academy' } });
  await prisma.$disconnect();
  rmSync(root, { recursive: true, force: true });
});

describe('the September report', () => {
  let report: Awaited<ReturnType<typeof makeReport>>;
  beforeAll(async () => {
    report = await makeReport();
  }, 300_000);

  it('covers the statement, with every figure in the snapshot', () => {
    expect(report.status).toBe('READY');
    expect(report.asOf).toBe('2026-09-30');
    expect(report.nextReportOn).toBe('2026-10-14');
    const s = report.snapshot!;
    expect(s.statementPeriod).toEqual({ start: '2026-09-01', end: '2026-09-30' });
    expect(s.matching).toMatchObject({
      credits: 247,
      matched: 240,
      waiting: 7,
      notFeeOrDuplicate: 0,
    });
    expect(s.summary.toConfirmCount).toBe(7);
    expect(s.toConfirm).toHaveLength(7);
    expect(s.toConfirm.every((t, i, all) => i === 0 || all[i - 1]!.valueDate >= t.valueDate)).toBe(
      true,
    );
    expect(s.summary.studentCount).toBe(fx.students.length);
    expect(s.summary.expectedKobo - s.summary.collectedKobo).toBeLessThanOrEqual(
      s.summary.owedKobo,
    );
    expect(s.headline).toMatch(
      /^Brookfield Academy has collected \d+% of this term’s fees\. ₦[\d.]+m is still owed\.$/,
    );
  });

  it('lists who still owes, largest first, with masked phones only', () => {
    const debtors = report.snapshot!.debtors;
    expect(debtors.length).toBe(report.snapshot!.summary.owingCount);
    expect(debtors.every((d, i) => i === 0 || debtors[i - 1]!.balanceKobo >= d.balanceKobo)).toBe(
      true,
    );
    expect(
      debtors.every((d) => d.phoneMasked === null || /^0800 \*\*\* \d{4}$/.test(d.phoneMasked)),
    ).toBe(true);
    expect(JSON.stringify(report.snapshot)).not.toMatch(/\+234|0800 \d{3} \d{4}/);
  });

  it('stores the PDF and the spreadsheet encrypted, and audits each download', async () => {
    const pdf = await as(() => reports.download(report.id, 'pdf'));
    expect(pdf.data.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.fileName).toBe('Brookfield Academy fee report 2026-09-30.pdf');

    const xlsx = await as(() => reports.download(report.id, 'xlsx'));
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(xlsx.data as unknown as ArrayBuffer);
    expect(book.worksheets[0]!.name).toBe('All classes');
    expect(book.worksheets.length).toBeGreaterThan(1);
    const phones = book.worksheets[0]!.getColumn(8).values.filter(
      (v): v is string => typeof v === 'string' && v !== 'Phone',
    );
    expect(phones.length).toBeGreaterThan(0);
    expect(phones.every((p) => /^0800 \d{3} \d{4}$/.test(p))).toBe(true);

    const stored = await prisma.storedFile.findMany({
      where: { schoolId, purpose: { in: ['REPORT_PDF', 'DEBTOR_XLSX'] } },
    });
    expect(stored.map((f) => f.purpose).sort()).toEqual(['DEBTOR_XLSX', 'REPORT_PDF']);

    const actions = (await prisma.auditLog.findMany({ where: { schoolId, entityId: report.id } }))
      .map((a) => a.action)
      .sort();
    expect(actions).toEqual([
      'report.download_pdf',
      'report.download_xlsx',
      'report.request',
      'report.view',
    ]);
  });

  it('never changes once made, even after a decision', async () => {
    const before = report.snapshot;
    const open = await as(() => transfers.list({ status: 'TO_CONFIRM', page: 1, pageSize: 50 }));
    const tobi = await as(() =>
      transfers.detail(open.items.find((t) => t.narration.includes('MUMMY TOBI'))!.id),
    );
    const studentId = tobi.suggestion!.students[0]!.studentId;
    await as(() =>
      review.decide(tobi.id, {
        action: 'APPLY',
        allocations: [{ studentId, amountKobo: tobi.amountKobo }],
        remember: false,
      }),
    );

    expect((await as(() => reports.detail(report.id))).snapshot).toEqual(before);
    const next = await makeReport();
    expect(next.snapshot!.summary.toConfirmCount).toBe(6);
    expect(next.snapshot!.summary.collectedKobo).toBe(
      before!.summary.collectedKobo + tobi.amountKobo,
    );
  }, 300_000);
});

describe('reports as of an earlier date', () => {
  it('leaves out payments after the as-of date', async () => {
    const early = await makeReport({ asOf: asLocalDate('2026-09-10') });
    const s = early.snapshot!;
    expect(s.statementPeriod).toEqual({ start: '2026-09-01', end: '2026-09-10' });
    expect(s.matching.credits).toBe(
      fx.september.rows.filter((r) => (r.creditKobo ?? 0) > 0 && r.valueDate <= '2026-09-10')
        .length,
    );
  }, 300_000);

  it('refuses a next report date that isn’t after the as-of date', async () => {
    await expect(
      as(() =>
        reports.request({
          asOf: asLocalDate('2026-09-30'),
          nextReportOn: asLocalDate('2026-09-30'),
        }),
      ),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('who still owes and reminders (live)', () => {
  it('shows the same balances as a fresh report, and audits the view', async () => {
    const live = await as(() => reports.debtors());
    const fresh = await makeReport({ asOf: live.asOf });
    expect(live.totalOwedKobo).toBe(fresh.snapshot!.summary.owedKobo);
    expect(live.items.map((d) => d.studentId)).toEqual(
      fresh.snapshot!.debtors.map((d) => d.studentId),
    );
    expect(
      await prisma.auditLog.count({ where: { schoolId, action: 'debtors.view' } }),
    ).toBeGreaterThan(0);
  }, 300_000);

  it('writes one polite message per family that owes, with a WhatsApp link', async () => {
    const reminders = await as(() => reports.reminders());
    const families = new Set((await as(() => reports.debtors())).items.map((d) => d.familyId));
    expect(reminders.map((r) => r.familyId).sort()).toEqual([...families].sort());
    for (const r of reminders) {
      expect(r.message).toContain('Brookfield Academy');
      expect(r.message).toContain('GTBank 0123456789');
      expect(r.message).not.toMatch(/\{\w+\}/);
      if (r.whatsappUrl) expect(r.whatsappUrl).toMatch(/^https:\/\/wa\.me\/234800\d{7}\?text=/);
    }
    expect(
      reminders.every((r, i) => i === 0 || reminders[i - 1]!.balanceKobo >= r.balanceKobo),
    ).toBe(true);

    const entry = await prisma.auditLog.findFirstOrThrow({
      where: { schoolId, action: 'reminders.view' },
      orderBy: { at: 'desc' },
    });
    expect(entry.meta).toEqual({ families: reminders.length });
  }, 300_000);
});
