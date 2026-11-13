import { randomBytes } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import type { BrookfieldFixture } from '@feewise/fixtures';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/core/audit/audit.service';
import type { PrismaService } from '../../src/core/prisma.service';
import { runWithContext } from '../../src/core/request-context';
import { createTenantClient } from '../../src/core/tenant/tenant-db';
import { seedBrookfield } from '../../src/dev/seed-brookfield';
import { RosterService } from '../../src/modules/roster/roster.service';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const roster = new RosterService(
  createTenantClient(prisma),
  new AuditService(prisma as unknown as PrismaService),
);

let brookfieldId: string;
let otherSchoolId: string;
let fx: BrookfieldFixture;

const inSchool = <T>(schoolId: string, fn: () => PromiseLike<T>) =>
  runWithContext(
    { requestId: 'int-test', userId: null, role: null, schoolId, platformRole: null },
    async () => await fn(),
  );
const asBrookfield = <T>(fn: () => PromiseLike<T>) => inSchool(brookfieldId, fn);

beforeAll(async () => {
  const seeded = await seedBrookfield(
    prisma,
    { fieldKey: randomBytes(32), hashKey: randomBytes(32) },
    { reset: true },
  );
  brookfieldId = seeded.schoolId;
  fx = seeded.fixture;
  await prisma.school.deleteMany({ where: { slug: 'int-roster-other' } });
  otherSchoolId = (
    await prisma.school.create({ data: { name: 'Other School', slug: 'int-roster-other' } })
  ).id;
});

afterAll(async () => {
  await prisma.school.deleteMany({
    where: { slug: { in: ['int-roster-other', 'brookfield-academy'] } },
  });
  await prisma.$disconnect();
});

describe('overview', () => {
  it('summarises Brookfield the way the fixture describes it', async () => {
    const o = await asBrookfield(() => roster.overview());
    expect(o.school).toEqual({ name: 'Brookfield Academy', slug: 'brookfield-academy' });
    expect(o.term?.label).toBe('First Term 2026/2027');
    expect(o.term?.startsOn).toBe('2026-09-08');
    expect(o.studentCount).toBe(236);
    expect(o.classCount).toBe(11);
    expect(o.familyCount).toBe(fx.families.length);
    expect(o.siblingFamilyCount).toBe(30);
    expect(o.expectedKobo).toBe(fx.students.reduce((sum, s) => sum + s.expectedKobo, 0));
    expect(o.withArrearsCount).toBe(15);
    expect(o.withDiscountCount).toBe(7);
  });
});

describe('fee schedule', () => {
  it('lists the 11 classes with their fees, student counts and expected totals', async () => {
    const f = await asBrookfield(() => roster.feeSchedule());
    expect(f.classes.map((c) => [c.code, c.feeKobo])).toEqual(
      fx.classes.map((c) => [c.code, c.feeKobo]),
    );
    for (const row of f.classes) {
      const kids = fx.students.filter((s) => s.classRef === `C-${row.code}`);
      expect(row.studentCount).toBe(kids.length);
      expect(row.expectedKobo).toBe(kids.reduce((sum, s) => sum + s.expectedKobo, 0));
    }
  });

  it('lists bus and feeding with who takes them', async () => {
    const f = await asBrookfield(() => roster.feeSchedule());
    const bus = f.feeItems.find((i) => i.name === 'School bus')!;
    const feeding = f.feeItems.find((i) => i.name === 'Feeding')!;
    expect(bus.amountKobo).toBe(6_000_000);
    expect(bus.classNames).toHaveLength(11);
    expect(bus.studentCount).toBe(fx.students.filter((s) => s.feeItemRefs.includes('BUS')).length);
    expect(feeding.classNames).toEqual([
      'Nursery 1',
      'Nursery 2',
      'Primary 1',
      'Primary 2',
      'Primary 3',
      'Primary 4',
      'Primary 5',
      'Primary 6',
    ]);
    expect(feeding.studentCount).toBe(
      fx.students.filter((s) => s.feeItemRefs.includes('FEEDING')).length,
    );
  });
});

describe('student list', () => {
  it('pages through all 236 students, each with the fixture’s expected fee', async () => {
    const seen = new Map<string, number>();
    for (const page of [1, 2, 3]) {
      const list = await asBrookfield(() => roster.students({ page, pageSize: 100 }));
      expect(list.total).toBe(236);
      for (const item of list.items) seen.set(item.externalId!, item.expectedKobo);
    }
    expect(seen.size).toBe(236);
    for (const s of fx.students) expect(seen.get(s.externalId)).toBe(s.expectedKobo);
  });

  it('filters by class code', async () => {
    const list = await asBrookfield(() =>
      roster.students({ class: 'NUR2', page: 1, pageSize: 50 }),
    );
    expect(list.total).toBe(fx.students.filter((s) => s.classRef === 'C-NUR2').length);
    expect(list.items.every((i) => i.className === 'Nursery 2')).toBe(true);
  });

  it('finds students by surname, nickname, several words or student ID', async () => {
    const bySurname = await asBrookfield(() =>
      roster.students({ search: 'akinola', page: 1, pageSize: 50 }),
    );
    expect(bySurname.items.map((i) => i.fullName)).toEqual(['Oluwatobiloba Akinola']);

    const byNickname = await asBrookfield(() =>
      roster.students({ search: 'tobi', page: 1, pageSize: 50 }),
    );
    expect(byNickname.items.map((i) => i.fullName)).toContain('Oluwatobiloba Akinola');

    const byWords = await asBrookfield(() =>
      roster.students({ search: 'chidiebere okonkwo', page: 1, pageSize: 50 }),
    );
    expect(byWords.items.map((i) => i.fullName)).toEqual(['Chidiebere Okonkwo']);
    expect(byWords.items[0]!.siblingCount).toBe(1);

    const target = fx.students[100]!;
    const byId = await asBrookfield(() =>
      roster.students({ search: target.externalId, page: 1, pageSize: 50 }),
    );
    expect(byId.items.map((i) => i.externalId)).toEqual([target.externalId]);
  });
});

describe('student detail', () => {
  it('shows family, siblings and the fee breakdown, and never a phone number', async () => {
    const list = await asBrookfield(() =>
      roster.students({ search: 'chidiebere', page: 1, pageSize: 5 }),
    );
    const detail = await asBrookfield(() => roster.student(list.items[0]!.id));
    expect(detail.fullName).toBe('Chidiebere Okonkwo');
    expect(detail.className).toBe('Primary 4');
    expect(detail.family.guardians.map((g) => g.fullName).sort()).toEqual([
      'Ikechukwu Okonkwo',
      'Ngozi Okonkwo',
    ]);
    expect(detail.siblings.map((s) => [s.fullName, s.className])).toEqual([
      ['Adaeze Okonkwo', 'Primary 2'],
    ]);
    expect(detail.fees.expectedKobo).toBe(20_000_000);

    const json = JSON.stringify(detail);
    expect(json).not.toMatch(/phone|\+234|v1\./i);
  });

  it('refuses a student from another school', async () => {
    const list = await asBrookfield(() => roster.students({ page: 1, pageSize: 1 }));
    await expect(inSchool(otherSchoolId, () => roster.student(list.items[0]!.id))).rejects.toThrow(
      NotFoundException,
    );
    const otherList = await inSchool(otherSchoolId, () =>
      roster.students({ page: 1, pageSize: 50 }),
    );
    expect(otherList.total).toBe(0);
  });
});
