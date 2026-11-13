import { randomBytes, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { asLocalDate, lagosToday, addDays, recordPaymentSchema, toKobo } from '@feewise/shared';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/core/audit/audit.service';
import type { PrismaService } from '../../src/core/prisma.service';
import { runWithContext } from '../../src/core/request-context';
import { createTenantClient } from '../../src/core/tenant/tenant-db';
import { seedBrookfield } from '../../src/dev/seed-brookfield';
import { seedRiverside } from '../../src/dev/seed-riverside';
import { ManualPaymentsService } from '../../src/modules/manual-payments/manual-payments.service';
import type { MatchTermJob } from '../../src/modules/matching/match.service';
import { TransfersService } from '../../src/modules/matching/transfers.service';
import { ReviewService } from '../../src/modules/review/review.service';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const db = createTenantClient(prisma);
const audit = new AuditService(prisma as unknown as PrismaService);
const jobs: MatchTermJob[] = [];
const queue = { add: async (_name: string, data: MatchTermJob) => void jobs.push(data) };
const payments = new ManualPaymentsService(db, audit, queue);
const transfers = new TransfersService(db, audit);
const review = new ReviewService(db, audit, queue);

let schoolId: string;
let userId: string;
const as = <T>(fn: () => PromiseLike<T>) =>
  runWithContext(
    { requestId: 'int-test', userId, role: 'BURSAR', schoolId, platformRole: null },
    async () => await fn(),
  );

const today = lagosToday();
const paid = async (studentId: string) =>
  Number(
    (
      await prisma.allocation.aggregate({
        where: { enrolment: { studentId } },
        _sum: { amountKobo: true },
      })
    )._sum.amountKobo ?? 0n,
  );

beforeAll(async () => {
  const seeded = await seedBrookfield(
    prisma,
    { fieldKey: randomBytes(32), hashKey: randomBytes(32) },
    { reset: true },
  );
  schoolId = seeded.schoolId;
  userId = (
    await prisma.user.upsert({
      where: { email: 'bursar@int-manual.test' },
      update: {},
      create: { email: 'bursar@int-manual.test', name: 'Int Bursar' },
    })
  ).id;
}, 300_000);

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { OR: [{ schoolId }, { actorUserId: userId }] } });
  await prisma.school.deleteMany({
    where: { slug: { in: ['brookfield-academy', 'riverside-montessori'] } },
  });
  await prisma.user.deleteMany({ where: { email: 'bursar@int-manual.test' } });
  await prisma.$disconnect();
});

describe('recording a cash payment', () => {
  it('applies it to the child at once, as a decision by a person', async () => {
    const student = await prisma.student.findFirstOrThrow({
      where: { schoolId },
      orderBy: { lastName: 'asc' },
    });
    jobs.length = 0;
    const { transferId } = await as(() =>
      payments.record({
        channel: 'CASH',
        receivedOn: today,
        payerName: 'Mrs Test',
        reference: 'REC-001',
        allocations: [{ studentId: student.id, amountKobo: toKobo(5_000_000) }],
      }),
    );

    const stored = await prisma.transaction.findUniqueOrThrow({
      where: { id: transferId },
      include: { outcome: true, allocations: true },
    });
    expect(stored).toMatchObject({
      importId: null,
      recordedById: userId,
      channel: 'CASH',
      senderName: 'Mrs Test',
      reference: 'REC-001',
      narration: 'Cash payment recorded by hand',
    });
    expect(Number(stored.amountKobo)).toBe(5_000_000);
    expect(stored.outcome).toMatchObject({ status: 'CONFIRMED', engineVersion: 'person', decidedById: userId });
    expect(stored.allocations).toHaveLength(1);
    expect(await paid(student.id)).toBe(5_000_000);
    expect(jobs).toHaveLength(1);

    const list = await as(() => transfers.list({ status: 'ALL', page: 1, pageSize: 50 }));
    const row = list.items.find((t) => t.id === transferId)!;
    expect(row).toMatchObject({
      status: 'MATCHED',
      channel: 'CASH',
      recordedByHand: true,
      confidenceWord: null,
      reference: 'REC-001',
    });
    expect(row.appliedTo.map((a) => [a.name, a.amountKobo])).toEqual([
      [`${student.firstName} ${student.lastName}`, 5_000_000],
    ]);
    const entry = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'payment.record', entityId: transferId },
    });
    // IDs and counts only: never a name, amount or reference.
    expect(entry.meta).toEqual({ channel: 'CASH', students: 1 });
  });

  it('splits one payment across brothers and sisters', async () => {
    const family = (
      await prisma.student.groupBy({
        by: ['familyId'],
        where: { schoolId },
        _count: { _all: true },
        having: { familyId: { _count: { gte: 2 } } },
      })
    )[0]!;
    const [a, b] = await prisma.student.findMany({
      where: { familyId: family.familyId },
      take: 2,
      orderBy: { firstName: 'asc' },
    });
    const { transferId } = await as(() =>
      payments.record({
        channel: 'POS',
        receivedOn: addDays(today, -1),
        allocations: [
          { studentId: a!.id, amountKobo: toKobo(3_000_000) },
          { studentId: b!.id, amountKobo: toKobo(2_000_000) },
        ],
      }),
    );
    const stored = await prisma.transaction.findUniqueOrThrow({ where: { id: transferId } });
    expect(Number(stored.amountKobo)).toBe(5_000_000);
    expect(stored.channel).toBe('POS');
    expect(await paid(a!.id)).toBeGreaterThanOrEqual(3_000_000);
    expect(await paid(b!.id)).toBeGreaterThanOrEqual(2_000_000);
  });

  it('refuses a future date, a student from another school, and a child listed twice', async () => {
    const student = await prisma.student.findFirstOrThrow({ where: { schoolId } });
    await expect(
      as(() =>
        payments.record({
          channel: 'CASH',
          receivedOn: addDays(today, 1),
          allocations: [{ studentId: student.id, amountKobo: toKobo(1_000) }],
        }),
      ),
    ).rejects.toThrow('That date is in the future.');

    const riverside = await seedRiverside(prisma, {
      fieldKey: randomBytes(32),
      hashKey: randomBytes(32),
    });
    const stranger = await prisma.student.findFirstOrThrow({ where: { schoolId: riverside.schoolId } });
    const before = await prisma.transaction.count({ where: { schoolId } });
    await expect(
      as(() =>
        payments.record({
          channel: 'CASH',
          receivedOn: today,
          allocations: [{ studentId: stranger.id, amountKobo: toKobo(1_000) }],
        }),
      ),
    ).rejects.toThrow(BadRequestException);
    await expect(
      as(() =>
        payments.record({
          channel: 'CASH',
          receivedOn: today,
          allocations: [{ studentId: randomUUID(), amountKobo: toKobo(1_000) }],
        }),
      ),
    ).rejects.toThrow('One of those students isn’t in a class this term.');
    expect(await prisma.transaction.count({ where: { schoolId } })).toBe(before);

    const twice = recordPaymentSchema.safeParse({
      channel: 'CASH',
      receivedOn: today,
      allocations: [
        { studentId: student.id, amountKobo: 1000 },
        { studentId: student.id, amountKobo: 1000 },
      ],
    });
    expect(twice.success).toBe(false);
  });
});

describe('removing a payment recorded by hand', () => {
  it('takes it and its allocations out, and says so in the audit log', async () => {
    const student = await prisma.student.findFirstOrThrow({
      where: { schoolId },
      orderBy: { lastName: 'desc' },
    });
    const before = await paid(student.id);
    const { transferId } = await as(() =>
      payments.record({
        channel: 'OTHER',
        receivedOn: today,
        allocations: [{ studentId: student.id, amountKobo: toKobo(1_234_500) }],
      }),
    );
    expect(await paid(student.id)).toBe(before + 1_234_500);

    // A person can't send it back to the to-confirm queue: it isn't a statement transfer.
    await expect(as(() => review.reopen(transferId))).rejects.toThrow(ConflictException);

    await as(() => payments.remove(transferId));
    expect(await paid(student.id)).toBe(before);
    expect(await prisma.transaction.findUnique({ where: { id: transferId } })).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: 'payment.remove', entityId: transferId } })).toBe(1);
    await expect(as(() => payments.remove(transferId))).rejects.toThrow(NotFoundException);
  });

  it('never removes a payment that came from a bank statement', async () => {
    const term = await prisma.term.findFirstOrThrow({ where: { schoolId, status: 'OPEN' } });
    const imp = await prisma.statementImport.create({
      data: { schoolId, termId: term.id, status: 'DONE' },
    });
    const fromBank = await prisma.transaction.create({
      data: {
        schoolId,
        termId: term.id,
        importId: imp.id,
        valueDate: new Date(asLocalDate('2026-09-10')),
        amountKobo: 1_000_000n,
        narration: 'TEST TRANSFER',
        fingerprint: randomUUID(),
      },
    });
    await expect(as(() => payments.remove(fromBank.id))).rejects.toThrow(ConflictException);
    expect(await prisma.transaction.findUnique({ where: { id: fromBank.id } })).not.toBeNull();
  });
});
