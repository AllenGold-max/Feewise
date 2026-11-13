import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { statementToXlsx, type BrookfieldFixture } from '@feewise/fixtures';
import type { TransferDetail } from '@feewise/shared';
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
import { MatchService, type MatchTermJob } from '../../src/modules/matching/match.service';
import { TransfersService } from '../../src/modules/matching/transfers.service';
import { ReviewService } from '../../src/modules/review/review.service';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const root = mkdtempSync(join(tmpdir(), 'feewise-review-'));
const db = createTenantClient(prisma);
const audit = new AuditService(prisma as unknown as PrismaService);
const files = new FileStore(db, new LocalDiskBlobStore(root), randomBytes(32));
const matchJobs: MatchTermJob[] = [];
const matchQueue = { add: async (_name: string, data: MatchTermJob) => void matchJobs.push(data) };
const imports = new StatementImportService(db, files, audit, { add: async () => undefined });
const importer = new StatementImporter(db, files, audit);
const matching = new MatchService(db, audit, matchQueue);
const transfers = new TransfersService(db, audit);
const review = new ReviewService(db, audit, matchQueue);

let fx: BrookfieldFixture;
let schoolId: string;
let termId: string;
const as = <T>(fn: () => PromiseLike<T>) =>
  runWithContext(
    { requestId: 'int-test', userId: null, role: 'OPERATOR', schoolId, platformRole: null },
    async () => await fn(),
  );

async function importStatement(statement: BrookfieldFixture['september']) {
  await as(async () => {
    const detail = await imports.upload(await statementToXlsx(fx.school.name, statement));
    await imports.confirm(detail.id, {
      mapping: detail.suggestedMapping!,
      bankName: 'GTBank',
      remember: true,
    });
    await importer.run(detail.id);
  });
  await as(() => matching.run(termId, { fromScratch: false, triggeredById: null }));
}

async function toConfirm(): Promise<TransferDetail[]> {
  const list = await as(() => transfers.list({ status: 'TO_CONFIRM', page: 1, pageSize: 50 }));
  return Promise.all(list.items.map((t) => as(() => transfers.detail(t.id))));
}

const find = (items: TransferDetail[], text: string) =>
  items.find((t) => t.narration.includes(text))!;

beforeAll(async () => {
  const seeded = await seedBrookfield(
    prisma,
    { fieldKey: randomBytes(32), hashKey: randomBytes(32) },
    { reset: true },
  );
  fx = seeded.fixture;
  schoolId = seeded.schoolId;
  termId = (await prisma.term.findFirstOrThrow({ where: { schoolId } })).id;
  await importStatement(fx.september);
}, 300_000);

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { schoolId } });
  await prisma.school.deleteMany({ where: { slug: 'brookfield-academy' } });
  await prisma.$disconnect();
  rmSync(root, { recursive: true, force: true });
});

describe('confirming the 7 September transfers', () => {
  it('starts with 7 to confirm, each with a suggestion and balances', async () => {
    const items = await toConfirm();
    expect(items).toHaveLength(7);
    const tobi = find(items, 'MUMMY TOBI');
    expect(tobi.suggestion?.students.map((s) => s.name)).toEqual(['Oluwatobiloba Akinola']);
    expect(tobi.suggestion?.students[0]!.balanceKobo).toBe(19_500_000);
    const duplicate = items.find((t) => t.whatToCheck?.startsWith('Same amount'))!;
    expect(duplicate.duplicateOf?.amountKobo).toBe(duplicate.amountKobo);
  });

  it('refuses amounts that don’t add up, a child from elsewhere, and deciding twice', async () => {
    const tobi = find(await toConfirm(), 'MUMMY TOBI');
    const studentId = tobi.suggestion!.students[0]!.studentId;
    await expect(
      as(() =>
        review.decide(tobi.id, {
          action: 'APPLY',
          allocations: [{ studentId, amountKobo: 1_000 }],
          remember: true,
        }),
      ),
    ).rejects.toThrow(BadRequestException);
    await expect(
      as(() =>
        review.decide(tobi.id, {
          action: 'APPLY',
          allocations: [{ studentId: randomUUID(), amountKobo: tobi.amountKobo }],
          remember: true,
        }),
      ),
    ).rejects.toThrow(/isn’t enrolled/);

    const uniform = find(await toConfirm(), 'UNIFORM');
    await as(() => review.decide(uniform.id, { action: 'NOT_A_FEE' }));
    await expect(as(() => review.decide(uniform.id, { action: 'NOT_A_FEE' }))).rejects.toThrow(
      ConflictException,
    );
  });

  it('confirms the rest the way a bursar would, remembering payers', async () => {
    const items = await toConfirm();
    const apply = (
      t: TransferDetail,
      allocations: Array<{ studentId: string; amountKobo: number }>,
    ) => as(() => review.decide(t.id, { action: 'APPLY', allocations, remember: true }));
    const whole = (t: TransferDetail) => [
      { studentId: t.suggestion!.students[0]!.studentId, amountKobo: t.amountKobo },
    ];
    // Where several children fit, a careful bursar applies the payment to the child it was really for (the answer
    // key's first likely child). Picking the wrong one would rightly turn that child's own payment into an overpayment.
    const intended = (t: TransferDetail, flag: string) => {
      const entry = fx.september.answerKey.find(
        (e) => e.expected.status === 'NEEDS_CONFIRMATION' && e.expected.flag === flag,
      )!;
      const ref =
        entry.expected.status === 'NEEDS_CONFIRMATION' ? entry.expected.likelyStudentRefs[0]! : '';
      const s = fx.students.find((x) => x.ref === ref)!;
      const chosen = t.suggestion!.students.find((x) => x.name === `${s.firstName} ${s.lastName}`)!;
      return [{ studentId: chosen.studentId, amountKobo: t.amountKobo }];
    };

    const tobi = await apply(find(items, 'MUMMY TOBI'), whole(find(items, 'MUMMY TOBI')));
    expect(tobi).toMatchObject({
      status: 'CONFIRMED',
      remembered: ['FOLASADE BAKARE', 'MUMMY TOBI'],
    });

    const siblings = find(items, 'CHIDI AND ADA');
    const split = await apply(
      siblings,
      siblings.suggestion!.split.map((s) => ({ studentId: s.studentId, amountKobo: s.amountKobo })),
    );
    expect(split.remembered).toHaveLength(1);

    const hallmark = find(items, 'HALLMARK');
    expect(
      (await apply(hallmark, intended(hallmark, 'COMPANY_PAYER_NO_CHILD'))).remembered,
    ).toEqual(['HALLMARK LOGISTICS LTD']);

    const adebayo = find(items, 'ADEBAYO SCHOOL FEES');
    const taiwo = adebayo.suggestion!.students.find((s) => s.name === 'Taiwo Adebayo')!;
    expect(
      (await apply(adebayo, [{ studentId: taiwo.studentId, amountKobo: adebayo.amountKobo }]))
        .remembered,
    ).toEqual([]); // "ADEBAYO M A" is too vague

    const cash = find(items, 'CASH DEP NUR 2');
    expect((await apply(cash, intended(cash, 'CASH_DEPOSIT_CLASS_ONLY'))).remembered).toEqual([]);

    const duplicate = items.find((t) => t.whatToCheck?.startsWith('Same amount'))!;
    await as(() =>
      review.decide(duplicate.id, {
        action: 'DUPLICATE',
        duplicateOfId: duplicate.suggestion?.duplicateOfId ?? null,
      }),
    );

    expect(matchJobs.length).toBeGreaterThanOrEqual(6); // each decision re-matches what's still open
    expect(
      (await as(() => transfers.list({ status: 'ALL', page: 1, pageSize: 1 }))).counts,
    ).toEqual({ matched: 245, toConfirm: 0, notChecked: 0 });
  });

  it('keeps people’s decisions through a re-match from scratch', async () => {
    const run = await as(() => matching.run(termId, { fromScratch: true, triggeredById: null }));
    expect(run).toMatchObject({ credits: 240, matched: 240, toConfirm: 0 });
    const decided = await prisma.transactionOutcome.groupBy({
      by: ['status'],
      where: { schoolId },
      _count: { _all: true },
    });
    expect(Object.fromEntries(decided.map((d) => [d.status, d._count._all]))).toEqual({
      AUTO_MATCHED: 240,
      CONFIRMED: 5,
      NOT_A_FEE: 1,
      DUPLICATE: 1,
    });
  });

  it('can undo a decision: payments removed, learned payer forgotten, back to confirm', async () => {
    const hallmark = (
      await as(() => transfers.list({ status: 'MATCHED', page: 1, pageSize: 100 }))
    ).items.find((t) => t.narration.includes('HALLMARK'));
    const id =
      hallmark?.id ??
      (
        await prisma.transaction.findFirstOrThrow({
          where: { schoolId, narration: { contains: 'HALLMARK' } },
        })
      ).id;
    await as(() => review.reopen(id));
    expect(await prisma.allocation.count({ where: { transactionId: id } })).toBe(0);
    expect(
      await prisma.payerAlias.count({
        where: { schoolId, normalisedText: 'HALLMARK LOGISTICS LTD' },
      }),
    ).toBe(0);
    const again = await as(() => transfers.detail(id));
    expect(again.status).toBe('TO_CONFIRM');
    await expect(as(() => review.reopen(id))).rejects.toThrow(ConflictException);

    await as(() =>
      review.decide(id, {
        action: 'APPLY',
        allocations: [
          { studentId: again.suggestion!.students[0]!.studentId, amountKobo: again.amountKobo },
        ],
        remember: true,
      }),
    );
  });

  it('audits every decision, with IDs and counts only', async () => {
    const entries = await prisma.auditLog.findMany({
      where: { schoolId, action: { startsWith: 'transfer.' } },
    });
    const actions = entries.map((e) => e.action);
    for (const action of [
      'transfer.confirm',
      'transfer.not_a_fee',
      'transfer.duplicate',
      'transfer.reopen',
    ])
      expect(actions).toContain(action);
    expect(JSON.stringify(entries.map((e) => e.meta))).not.toMatch(/TOBI|BAKARE|HALLMARK|ADEBAYO/);
  });
});

describe('October: the remembered payer at work', () => {
  it('matches MUMMY TOBI automatically through the payer confirmed in September', async () => {
    await importStatement(fx.october);
    const october = await as(() => transfers.list({ status: 'ALL', page: 1, pageSize: 100 }));
    const tobi = october.items.find(
      (t) => t.narration.includes('MUMMY TOBI') && t.valueDate.startsWith('2026-10'),
    )!;
    expect(tobi).toMatchObject({
      status: 'MATCHED',
      viaRememberedPayer: true,
      method: 'INSTALMENT',
    });
    expect(tobi.appliedTo.map((a) => a.name)).toEqual(['Oluwatobiloba Akinola']);
    expect(october.counts.toConfirm).toBe(0);
  });
});
