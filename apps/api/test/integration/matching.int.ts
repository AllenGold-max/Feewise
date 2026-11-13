import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { statementToXlsx, type BrookfieldFixture } from '@feewise/fixtures';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/core/audit/audit.service';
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
import { RosterService } from '../../src/modules/roster/roster.service';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const root = mkdtempSync(join(tmpdir(), 'feewise-match-'));
const db = createTenantClient(prisma);
const audit = new AuditService(prisma as unknown as PrismaService);
const files = new FileStore(db, new LocalDiskBlobStore(root), randomBytes(32));
const noQueue = { add: async () => undefined };
const imports = new StatementImportService(db, files, audit, noQueue);
const importer = new StatementImporter(db, files, audit);
const matching = new MatchService(db, audit, noQueue);
const transfers = new TransfersService(db, audit);
const roster = new RosterService(db, audit);

let fx: BrookfieldFixture;
let schoolId: string;
let termId: string;
const asBrookfield = <T>(fn: () => PromiseLike<T>) =>
  runWithContext(
    { requestId: 'int-test', userId: null, role: 'OPERATOR', schoolId, platformRole: null },
    async () => await fn(),
  );

beforeAll(async () => {
  const seeded = await seedBrookfield(
    prisma,
    { fieldKey: randomBytes(32), hashKey: randomBytes(32) },
    { reset: true },
  );
  fx = seeded.fixture;
  schoolId = seeded.schoolId;
  termId = (await prisma.term.findFirstOrThrow({ where: { schoolId } })).id;
  await asBrookfield(async () => {
    const detail = await imports.upload(await statementToXlsx(fx.school.name, fx.september));
    await imports.confirm(detail.id, {
      mapping: detail.suggestedMapping!,
      bankName: 'GTBank',
      remember: false,
    });
    await importer.run(detail.id);
  });
}, 300_000);

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { schoolId } });
  await prisma.school.deleteMany({ where: { slug: 'brookfield-academy' } });
  await prisma.$disconnect();
  rmSync(root, { recursive: true, force: true });
});

const septAmount = new Map<string, number>();

describe('matching the September statement', () => {
  it('auto-matches 240 transfers and leaves 7 for a person', async () => {
    const run = await asBrookfield(() =>
      matching.run(termId, { fromScratch: false, triggeredById: null }),
    );
    expect(run).toMatchObject({ status: 'DONE', credits: 247, matched: 240, toConfirm: 7 });

    const counts = (
      await asBrookfield(() => transfers.list({ status: 'ALL', page: 1, pageSize: 1 }))
    ).counts;
    expect(counts).toEqual({ matched: 240, toConfirm: 7, notChecked: 0 });
  });

  it('stores allocations that add up to every matched transfer, and none for the 7', async () => {
    const rows = await prisma.transaction.findMany({
      where: { schoolId },
      include: { outcome: true, allocations: true },
    });
    for (const t of rows) {
      septAmount.set(t.id, Number(t.amountKobo));
      const applied = t.allocations.reduce((s, a) => s + a.amountKobo, 0n);
      if (t.outcome!.status === 'AUTO_MATCHED') expect(applied).toBe(t.amountKobo);
      else expect(t.allocations).toHaveLength(0);
    }
  });

  it('explains the transfers to confirm in plain words', async () => {
    const toConfirm = await asBrookfield(() =>
      transfers.list({ status: 'TO_CONFIRM', page: 1, pageSize: 50 }),
    );
    expect(toConfirm.total).toBe(7);
    const checks = toConfirm.items.map((t) => t.whatToCheck);
    expect(checks).toContain('Looks like payment for uniform and books, not school fees.');
    expect(checks).toContain('Paid by a company with no child named. Ask which child it’s for.');
    expect(checks.find((c) => c?.startsWith('Says “Mummy Tobi”'))).toBe(
      'Says “Mummy Tobi”, but the sender isn’t a parent on record. Check it’s for Oluwatobiloba Akinola.',
    );
    // The children are listed in class order (Adaeze is in Primary 2, Chidiebere in Primary 4).
    expect(checks).toContain(
      'For Adaeze Okonkwo and Chidiebere Okonkwo, but ₦45,000 short of their fees together. Check how to split it.',
    );
  });

  it('shows why a transfer matched', async () => {
    const matched = await asBrookfield(() =>
      transfers.list({ status: 'MATCHED', page: 1, pageSize: 100 }),
    );
    const sibling = matched.items.find((t) => t.method === 'SIBLING')!;
    const detail = await asBrookfield(() => transfers.detail(sibling.id));
    expect(detail.appliedTo.length).toBeGreaterThanOrEqual(2);
    expect(detail.reasons.some((r) => r.includes('owe together'))).toBe(true);
    expect(detail.confidenceWord).toBe('Very likely');
  });

  it('decides nothing new when run again', async () => {
    const before = await prisma.transactionOutcome.findMany({
      where: { schoolId },
      orderBy: { transactionId: 'asc' },
      select: { transactionId: true, status: true },
    });
    const run = await asBrookfield(() =>
      matching.run(termId, { fromScratch: false, triggeredById: null }),
    );
    // Only the 7 still waiting for a person are looked at again, and they stay where they were.
    expect(run).toMatchObject({ credits: 7, matched: 0, toConfirm: 7 });
    const after = await prisma.transactionOutcome.findMany({
      where: { schoolId },
      orderBy: { transactionId: 'asc' },
      select: { transactionId: true, status: true },
    });
    expect(after).toEqual(before);
  });

  it('never changes a decision a person made, even when re-matching from scratch', async () => {
    const uniform = (
      await asBrookfield(() => transfers.list({ status: 'TO_CONFIRM', page: 1, pageSize: 50 }))
    ).items.find((t) => t.narration.includes('UNIFORM'))!;
    await prisma.transactionOutcome.update({
      where: { transactionId: uniform.id },
      data: { status: 'NOT_A_FEE', decidedAt: new Date() },
    });

    const run = await asBrookfield(() =>
      matching.run(termId, { fromScratch: true, triggeredById: null }),
    );
    expect(run).toMatchObject({ credits: 246, matched: 240, toConfirm: 6 });
    const kept = await prisma.transactionOutcome.findUniqueOrThrow({
      where: { transactionId: uniform.id },
    });
    expect(kept.status).toBe('NOT_A_FEE');
  });

  it('shows each student their payments with a running balance', async () => {
    const instalmentKid = fx.september.answerKey.find((e) => e.category === 'INSTALMENT')!;
    const ref =
      instalmentKid.expected.status === 'AUTO_MATCHED'
        ? instalmentKid.expected.allocations[0]!.studentRef
        : '';
    const kid = fx.students.find((s) => s.ref === ref)!;
    const list = await asBrookfield(() =>
      roster.students({ search: kid.externalId, page: 1, pageSize: 5 }),
    );
    const detail = await asBrookfield(() => roster.student(list.items[0]!.id));

    const expectedPayments = fx.september.answerKey.filter(
      (e) =>
        e.expected.status === 'AUTO_MATCHED' &&
        e.expected.allocations.some((a) => a.studentRef === ref),
    );
    expect(detail.payments).toHaveLength(expectedPayments.length);
    const paid = detail.payments.reduce((s, p) => s + p.appliedKobo, 0);
    expect(detail.paidKobo).toBe(paid);
    expect(detail.balanceKobo).toBe(kid.expectedKobo - paid);
    expect(detail.payments.at(-1)!.balanceAfterKobo).toBe(detail.balanceKobo);
    expect(list.items[0]!.paidKobo).toBe(paid);
  });

  it('adds collected money and the to-confirm count to the overview', async () => {
    const o = await asBrookfield(() => roster.overview());
    const collected = await prisma.allocation.aggregate({
      where: { schoolId },
      _sum: { amountKobo: true },
    });
    expect(o.collectedKobo).toBe(Number(collected._sum.amountKobo));
    expect(o.toConfirmCount).toBe(6);
    expect(o.notCheckedCount).toBe(0);
  });
});
