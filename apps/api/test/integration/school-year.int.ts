import { randomBytes, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { asLocalDate, toKobo, type NextTermInput } from '@feewise/shared';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/core/audit/audit.service';
import type { PrismaService } from '../../src/core/prisma.service';
import { runWithContext } from '../../src/core/request-context';
import { createTenantClient } from '../../src/core/tenant/tenant-db';
import { seedBrookfield } from '../../src/dev/seed-brookfield';
import type { MatchTermJob } from '../../src/modules/matching/match.service';
import { SchoolSetupService } from '../../src/modules/school-setup/school-setup.service';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const db = createTenantClient(prisma);
const matchJobs: MatchTermJob[] = [];
const setup = new SchoolSetupService(db, new AuditService(prisma as unknown as PrismaService), {
  add: async (_n: string, data: MatchTermJob) => void matchJobs.push(data),
});

let schoolId: string;
const as = <T>(fn: () => PromiseLike<T>) =>
  runWithContext(
    { requestId: 'int-test', userId: null, role: 'PROPRIETOR', schoolId, platformRole: null },
    async () => await fn(),
  );
const dates = (startsOn: string, endsOn: string) => ({
  startsOn: asLocalDate(startsOn),
  endsOn: asLocalDate(endsOn),
});
const openTerm = () => prisma.term.findFirstOrThrow({ where: { schoolId, status: 'OPEN' } });
/** A made-up finished statement import for hand-built transactions to hang off. */
const testImport = async (termId: string) =>
  (await prisma.statementImport.create({ data: { schoolId, termId, status: 'DONE' } })).id;

beforeAll(async () => {
  const seeded = await seedBrookfield(
    prisma,
    { fieldKey: randomBytes(32), hashKey: randomBytes(32) },
    { reset: true },
  );
  schoolId = seeded.schoolId;
}, 300_000);

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { schoolId } });
  await prisma.school.deleteMany({ where: { slug: 'brookfield-academy' } });
  await prisma.$disconnect();
});

describe('setting up the term', () => {
  it('shows the classes, fees, extras and the term that comes next', async () => {
    const s = await as(() => setup.setup());
    expect(s.classes).toHaveLength(11);
    expect(s.classes.reduce((n, c) => n + c.studentCount, 0)).toBe(236);
    expect(s.feeItems.map((f) => f.name).sort()).toEqual(['Feeding', 'School bus']);
    expect(s.next).toEqual({ label: 'Second Term 2026/2027', newSession: false, promotions: [] });
  });

  it('changes a fee and re-matches what is waiting', async () => {
    const s = await as(() => setup.setup());
    const p1 = s.classes.find((c) => c.name === 'Primary 1')!;
    matchJobs.length = 0;
    await as(() => setup.updateClass(p1.id, { feeKobo: toKobo(20_000_000) }));
    expect((await as(() => setup.setup())).classes.find((c) => c.id === p1.id)!.feeKobo).toBe(
      20_000_000,
    );
    expect(matchJobs).toHaveLength(1);
    await as(() => setup.updateClass(p1.id, { feeKobo: p1.feeKobo }));
  });

  it('adds, reorders and removes an empty class, but never one with students', async () => {
    await as(() => setup.addClass({ name: 'Creche', code: 'CRECHE', feeKobo: toKobo(15_000_000) }));
    await expect(
      as(() => setup.addClass({ name: 'Creche 2', code: 'CRECHE', feeKobo: toKobo(1) })),
    ).rejects.toThrow(ConflictException);
    const s = await as(() => setup.setup());
    const creche = s.classes.find((c) => c.code === 'CRECHE')!;
    expect(creche.sortOrder).toBe(12);
    await as(() =>
      setup.reorderClasses([
        creche.id,
        ...s.classes.filter((c) => c.id !== creche.id).map((c) => c.id),
      ]),
    );
    expect((await as(() => setup.setup())).classes[0]!.code).toBe('CRECHE');

    await expect(
      as(() => setup.removeClass(s.classes.find((c) => c.code !== 'CRECHE')!.id)),
    ).rejects.toThrow(ConflictException);
    await as(() => setup.removeClass(creche.id));
    expect((await as(() => setup.setup())).classes).toHaveLength(11);
  });
});

describe('the next term', () => {
  it('refuses while transfers wait, unless the school chooses to carry balances anyway', async () => {
    const term = await openTerm();
    const transaction = await prisma.transaction.create({
      data: {
        schoolId,
        termId: term.id,
        importId: await testImport(term.id),
        valueDate: new Date('2026-09-10'),
        amountKobo: 1_000_000n,
        narration: 'TEST',
        fingerprint: randomUUID(),
      },
    });
    await prisma.transactionOutcome.create({
      data: {
        schoolId,
        transactionId: transaction.id,
        status: 'NEEDS_CONFIRMATION',
        confidence: 40,
        engineVersion: 'test',
      },
    });
    const input: NextTermInput = {
      ...dates('2027-01-11', '2027-04-09'),
      promotions: [],
      carryAnyway: false,
    };
    await expect(as(() => setup.startNextTerm(input))).rejects.toThrow(
      /still waiting to be confirmed/,
    );
    await prisma.transaction.delete({ where: { id: transaction.id } });
  });

  it('carries every continuing student, with what they owe or have in credit, their extras and discounts', async () => {
    const term = await openTerm();
    const enrolments = await prisma.enrolment.findMany({
      where: { schoolId, termId: term.id },
      include: { feeItems: true, discounts: true },
    });
    // One student pays more than they owe (in credit), one leaves the school.
    const payer = enrolments.find(
      (e) => e.feeItems.length === 0 && e.discounts.length === 0 && e.openingBalanceKobo === 0n,
    )!;
    const fee = await prisma.classFee.findFirstOrThrow({
      where: { termId: term.id, classId: payer.classId },
    });
    const credit = await prisma.transaction.create({
      data: {
        schoolId,
        termId: term.id,
        importId: await testImport(term.id),
        valueDate: new Date('2026-09-12'),
        amountKobo: fee.amountKobo + 500_000n,
        narration: 'TEST',
        fingerprint: randomUUID(),
      },
    });
    await prisma.transactionOutcome.create({
      data: {
        schoolId,
        transactionId: credit.id,
        status: 'CONFIRMED',
        confidence: 100,
        engineVersion: 'person',
      },
    });
    await prisma.allocation.create({
      data: {
        schoolId,
        transactionId: credit.id,
        enrolmentId: payer.id,
        amountKobo: fee.amountKobo + 500_000n,
      },
    });
    const leaver = enrolments.find((e) => e.id !== payer.id)!;
    await as(() => setup.setStudentStatus(leaver.studentId, 'WITHDRAWN'));

    const input: NextTermInput = {
      ...dates('2027-01-11', '2027-04-09'),
      promotions: [],
      carryAnyway: false,
    };
    const preview = await as(() => setup.previewNextTerm(input));
    expect(preview).toMatchObject({
      label: 'Second Term 2026/2027',
      newSession: false,
      continuing: 235,
      leaving: 0,
      notContinuing: 1,
      creditKobo: 500_000,
      toConfirmCount: 0,
    });

    expect(await as(() => setup.startNextTerm(input))).toEqual({ label: 'Second Term 2026/2027' });
    const next = await openTerm();
    expect(next).toMatchObject({ name: 'SECOND', session: '2026/2027' });
    expect((await prisma.term.findUniqueOrThrow({ where: { id: term.id } })).status).toBe('CLOSED');

    const carried = await prisma.enrolment.findMany({
      where: { termId: next.id },
      include: { feeItems: true, discounts: true },
    });
    expect(carried).toHaveLength(235);
    expect(carried.find((e) => e.studentId === leaver.studentId)).toBeUndefined();
    expect(carried.find((e) => e.studentId === payer.studentId)!.openingBalanceKobo).toBe(
      -500_000n,
    );
    expect(carried.reduce((n, e) => n + Math.max(0, Number(e.openingBalanceKobo)), 0)).toBe(
      preview.arrearsKobo,
    );
    const oldExtras = enrolments
      .filter((e) => e.studentId !== leaver.studentId)
      .reduce((n, e) => n + e.feeItems.length, 0);
    expect(carried.reduce((n, e) => n + e.feeItems.length, 0)).toBe(oldExtras);
    expect(carried.reduce((n, e) => n + e.discounts.length, 0)).toBe(
      enrolments
        .filter((e) => e.studentId !== leaver.studentId)
        .reduce((n, e) => n + e.discounts.length, 0),
    );
    expect(await prisma.classFee.count({ where: { termId: next.id } })).toBe(11);
    expect(await prisma.feeItem.count({ where: { termId: next.id } })).toBe(2);
  }, 300_000);

  it('promotes at a new session; the top class leaves', async () => {
    await as(() =>
      setup.startNextTerm({
        ...dates('2027-04-26', '2027-07-23'),
        promotions: [],
        carryAnyway: false,
      }),
    );
    const s = await as(() => setup.setup());
    expect(s.next).toMatchObject({ label: 'First Term 2027/2028', newSession: true });
    const promotions = s.next!.promotions;
    expect(promotions.at(-1)!.toClassId).toBeNull();

    await expect(
      as(() =>
        setup.startNextTerm({
          ...dates('2027-09-13', '2027-12-17'),
          promotions: promotions.slice(1),
          carryAnyway: false,
        }),
      ),
    ).rejects.toThrow(BadRequestException);

    const third = await openTerm();
    const top = s.classes.at(-1)!;
    const topStudents = (
      await prisma.enrolment.findMany({
        where: { termId: third.id, classId: top.id },
        select: { studentId: true },
      })
    ).map((e) => e.studentId);
    const firstClass = s.classes[0]!;
    const firstCount = await prisma.enrolment.count({
      where: { termId: third.id, classId: firstClass.id },
    });

    await as(() =>
      setup.startNextTerm({ ...dates('2027-09-13', '2027-12-17'), promotions, carryAnyway: false }),
    );
    const first = await openTerm();
    expect(first).toMatchObject({ name: 'FIRST', session: '2027/2028' });
    expect(
      await prisma.enrolment.count({ where: { termId: first.id, classId: firstClass.id } }),
    ).toBe(0);
    expect(
      await prisma.enrolment.count({ where: { termId: first.id, classId: s.classes[1]!.id } }),
    ).toBe(firstCount);
    expect(
      await prisma.student.count({ where: { id: { in: topStudents }, status: 'GRADUATED' } }),
    ).toBe(topStudents.length);
  }, 300_000);
});
