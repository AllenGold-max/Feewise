import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { statementToCsv, statementToXlsx, type BrookfieldFixture } from '@feewise/fixtures';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/core/audit/audit.service';
import { LocalDiskBlobStore } from '../../src/core/files/blob-store';
import { FileStore } from '../../src/core/files/file-store';
import type { PrismaService } from '../../src/core/prisma.service';
import { runWithContext } from '../../src/core/request-context';
import { createTenantClient } from '../../src/core/tenant/tenant-db';
import { seedBrookfield } from '../../src/dev/seed-brookfield';
import {
  StatementImportService,
  type StatementImportJob,
} from '../../src/modules/imports/statement-import.service';
import { StatementImporter } from '../../src/modules/imports/statement-importer';
import { TransfersService } from '../../src/modules/matching/transfers.service';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const root = mkdtempSync(join(tmpdir(), 'feewise-import-'));
const db = createTenantClient(prisma);
const files = new FileStore(db, new LocalDiskBlobStore(root), randomBytes(32));
const audit = new AuditService(prisma as unknown as PrismaService);
const queued: StatementImportJob[] = [];
const service = new StatementImportService(db, files, audit, {
  add: async (_name, data) => {
    queued.push(data);
  },
});
const importer = new StatementImporter(db, files, audit);
const transfers = new TransfersService(db, audit);

let fx: BrookfieldFixture;
let brookfieldId: string;
let otherSchoolId: string;
const inSchool = <T>(schoolId: string, fn: () => PromiseLike<T>) =>
  runWithContext(
    { requestId: 'int-test', userId: null, role: null, schoolId, platformRole: null },
    async () => await fn(),
  );
const asBrookfield = <T>(fn: () => PromiseLike<T>) => inSchool(brookfieldId, fn);
const septCredits = () => fx.september.rows.filter((r) => r.creditKobo !== null);
const septDebits = () => fx.september.rows.filter((r) => r.debitKobo !== null);

beforeAll(async () => {
  const seeded = await seedBrookfield(
    prisma,
    { fieldKey: randomBytes(32), hashKey: randomBytes(32) },
    { reset: true },
  );
  brookfieldId = seeded.schoolId;
  fx = seeded.fixture;
  await prisma.school.deleteMany({ where: { slug: 'int-import-other' } });
  otherSchoolId = (
    await prisma.school.create({ data: { name: 'Other School', slug: 'int-import-other' } })
  ).id;
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { schoolId: { in: [brookfieldId, otherSchoolId] } } });
  await prisma.school.deleteMany({
    where: { slug: { in: ['int-import-other', 'brookfield-academy'] } },
  });
  await prisma.$disconnect();
  rmSync(root, { recursive: true, force: true });
});

describe('importing the Brookfield September statement', () => {
  let xlsxImportId: string;

  it('reads an XLSX upload, finds the header and guesses a GTBank mapping', async () => {
    const detail = await asBrookfield(async () =>
      service.upload(await statementToXlsx(fx.school.name, fx.september)),
    );
    xlsxImportId = detail.id;
    expect(detail.status).toBe('NEEDS_MAPPING');
    expect(detail.headerRowIndex).toBe(10);
    expect(detail.mappingSource).toBe('GUESSED');
    expect(detail.suggestedBankName).toBe('GTBank');
    expect(detail.columns.map((c) => c.label)).toEqual([
      'Trans. Date',
      'Value. Date',
      'Reference',
      'Debits',
      'Credits',
      'Balance',
      'Originating Branch',
      'Remarks',
    ]);
    expect(detail.columns[7]!.samples).toHaveLength(3);
  });

  it('previews exactly what will be imported', async () => {
    const detail = await asBrookfield(() => service.detail(xlsxImportId));
    const preview = await asBrookfield(() =>
      service.preview(xlsxImportId, detail.suggestedMapping!),
    );
    expect(preview.creditCount).toBe(247);
    expect(preview.debitCount).toBe(septDebits().length);
    expect(preview.creditTotalKobo).toBe(septCredits().reduce((s, r) => s + r.creditKobo!, 0));
    expect(preview.skipped).toEqual([]);
    expect(preview.rows).toHaveLength(20);
    expect(preview.periodStart).toBe('2026-09-01');
    expect(preview.periodEnd).toBe('2026-09-30');
  });

  it('confirms, remembers the mapping and queues a job that carries IDs only', async () => {
    const detail = await asBrookfield(() => service.detail(xlsxImportId));
    const summary = await asBrookfield(() =>
      service.confirm(xlsxImportId, {
        mapping: detail.suggestedMapping!,
        bankName: 'GTBank',
        remember: true,
      }),
    );
    expect(summary.status).toBe('QUEUED');
    expect(queued.at(-1)).toEqual({ importId: xlsxImportId, schoolId: brookfieldId, userId: null });
    await expect(
      asBrookfield(() =>
        service.confirm(xlsxImportId, {
          mapping: detail.suggestedMapping!,
          bankName: 'GTBank',
          remember: true,
        }),
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('imports the 247 credits and counts the debits it skipped', async () => {
    const outcome = await asBrookfield(() => importer.run(xlsxImportId));
    expect(outcome).toMatchObject({
      credits: 247,
      duplicates: 0,
      debits: septDebits().length,
      skippedRows: 0,
    });

    const list = await asBrookfield(() => service.list());
    expect(list[0]).toMatchObject({
      id: xlsxImportId,
      status: 'DONE',
      creditsCount: 247,
      debitsSkipped: septDebits().length,
      bankName: 'GTBank',
    });

    const firstPage = await asBrookfield(() =>
      transfers.list({ importId: xlsxImportId, status: 'ALL', page: 1, pageSize: 100 }),
    );
    expect(firstPage.total).toBe(247);
    expect(firstPage.totalKobo).toBe(septCredits().reduce((s, r) => s + r.creditKobo!, 0));
    expect(firstPage.counts).toEqual({ matched: 0, toConfirm: 0, notChecked: 247 });
    const everything = [1, 2, 3].map((page) =>
      asBrookfield(() =>
        transfers.list({ importId: xlsxImportId, status: 'ALL', page, pageSize: 100 }),
      ),
    );
    const items = (await Promise.all(everything)).flatMap((p) => p.items);
    expect(new Set(items.map((t) => t.id)).size).toBe(247);
    const tobi = items.find((t) => t.narration.includes('MUMMY TOBI'))!;
    expect(tobi).toMatchObject({
      senderName: 'FOLASADE BAKARE',
      channel: 'TRANSFER',
      valueDate: '2026-09-11',
      postedAt: '2026-09-11T06:58:13.000Z',
    });

    // Running the job again does nothing.
    expect(await asBrookfield(() => importer.run(xlsxImportId))).toBeNull();
  });

  it('remembers the layout for the CSV export, and never imports a payment twice', async () => {
    const detail = await asBrookfield(() =>
      service.upload(Buffer.from(statementToCsv(fx.school.name, fx.september))),
    );
    expect(detail.mappingSource).toBe('REMEMBERED');
    expect(detail.suggestedBankName).toBe('GTBank');
    expect(detail.suggestedMapping?.amounts).toEqual({ style: 'SPLIT', credit: 4, debit: 3 });
    // Remembered from the XLSX ("2026-09-01"), but this CSV writes "01-Sep-2026": the date format adapts by itself.
    expect(detail.suggestedMapping?.dateFormat).toBe('DD-MMM-YYYY');

    await asBrookfield(() =>
      service.confirm(detail.id, {
        mapping: detail.suggestedMapping!,
        bankName: 'GTBank',
        remember: false,
      }),
    );
    const outcome = await asBrookfield(() => importer.run(detail.id));
    expect(outcome).toMatchObject({
      credits: 0,
      duplicates: 247,
      debits: septDebits().length,
      skippedRows: 0,
    });

    const all = await asBrookfield(() => transfers.list({ status: 'ALL', page: 1, pageSize: 1 }));
    expect(all.total).toBe(247);
  });

  it('refuses files it cannot read, with a reason the bursar can act on', async () => {
    await expect(asBrookfield(() => service.upload(Buffer.from('%PDF-1.7\n')))).rejects.toThrow(
      /PDF statements aren't supported yet/,
    );
    await expect(asBrookfield(() => service.upload(Buffer.alloc(0)))).rejects.toThrow(
      BadRequestException,
    );
  });

  it('flags a file with no recognisable header instead of guessing', async () => {
    const detail = await asBrookfield(() =>
      service.upload(Buffer.from('Hello,World\r\nfoo,bar\r\n')),
    );
    expect(detail).toMatchObject({
      errorCode: 'NO_HEADER',
      mappingSource: 'NONE',
      suggestedMapping: null,
      columns: [],
    });
  });

  it('keeps statements inside their school', async () => {
    await expect(inSchool(otherSchoolId, () => service.detail(xlsxImportId))).rejects.toThrow(
      NotFoundException,
    );
    expect(
      (
        await inSchool(otherSchoolId, () =>
          transfers.list({ status: 'ALL', page: 1, pageSize: 10 }),
        )
      ).total,
    ).toBe(0);
  });

  it('writes audit entries with IDs and counts only, never narrations or names', async () => {
    const entries = await prisma.auditLog.findMany({ where: { schoolId: brookfieldId } });
    const actions = new Set(entries.map((e) => e.action));
    for (const action of [
      'statement.upload',
      'statement.view',
      'statement.preview',
      'mapping.save',
      'statement.confirm',
      'statement.import',
      'transfers.view',
    ]) {
      expect(actions).toContain(action);
    }
    const metaText = JSON.stringify(entries.map((e) => e.meta));
    expect(metaText).not.toMatch(/TOBI|BAKARE|FEES|NIP|ADEBAYO/i);
  });
});
