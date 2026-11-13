import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConflictException } from '@nestjs/common';
import { generateBrookfield, rosterToCsv } from '@feewise/fixtures';
import { asLocalDate, createSchoolSchema, toKobo, type RosterMapping } from '@feewise/shared';
import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/core/audit/audit.service';
import { RateLimiter } from '../../src/core/auth/rate-limiter';
import { SessionStore } from '../../src/core/auth/session-store';
import type { Env } from '../../src/core/env';
import { LocalDiskBlobStore } from '../../src/core/files/blob-store';
import { FileStore } from '../../src/core/files/file-store';
import type { PrismaService } from '../../src/core/prisma.service';
import { redisConnectionOptions } from '../../src/core/redis.module';
import { runWithContext } from '../../src/core/request-context';
import { createTenantClient } from '../../src/core/tenant/tenant-db';
import { AuthService } from '../../src/modules/auth/auth.service';
import { PlatformSchoolsService } from '../../src/modules/platform/platform.module';
import {
  RosterImportService,
  type RosterImportJob,
} from '../../src/modules/roster-import/roster-import.service';
import { RosterImporter } from '../../src/modules/roster-import/roster-importer';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const redis = new Redis({ ...redisConnectionOptions(process.env.REDIS_URL!), db: 15 });
const root = mkdtempSync(join(tmpdir(), 'feewise-onboarding-'));
const db = createTenantClient(prisma);
const audit = new AuditService(prisma as unknown as PrismaService);
const files = new FileStore(db, new LocalDiskBlobStore(root), randomBytes(32));
const env = {
  WEB_ORIGINS: 'http://localhost:5173',
  FIELD_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  PHONE_HASH_KEY: randomBytes(32).toString('base64'),
} as Env;
const platform = new PlatformSchoolsService(prisma as unknown as PrismaService, audit, env);
const jobs: RosterImportJob[] = [];
const roster = new RosterImportService(db, files, audit, {
  add: async (_n: string, data: RosterImportJob) => void jobs.push(data),
});
const importer = new RosterImporter(db, files, audit, env);
const auth = new AuthService(
  prisma as unknown as PrismaService,
  new SessionStore(redis),
  new RateLimiter(redis),
  audit,
);

const fx = generateBrookfield();
const SLUG = 'int-onboard-academy';
let operatorId: string;
let schoolId: string;

const asOperator = <T>(fn: () => PromiseLike<T>, school: string | null = null) =>
  runWithContext(
    {
      requestId: 'int-test',
      userId: operatorId,
      role: school ? 'OPERATOR' : null,
      schoolId: school,
      platformRole: 'OPERATOR',
    },
    async () => await fn(),
  );
const inSchool = <T>(fn: () => PromiseLike<T>) => asOperator(fn, schoolId);

const newSchool = (slug = SLUG) =>
  createSchoolSchema.parse({
    name: 'Int Onboard Academy',
    slug,
    term: {
      session: fx.term.session,
      name: fx.term.name,
      startsOn: fx.term.startsOn,
      endsOn: fx.term.endsOn,
    },
    classes: fx.classes.map((c) => ({ name: c.name, code: c.code, feeKobo: c.feeKobo })),
    feeItems: fx.feeItems.map((i) => ({ name: i.name, amountKobo: i.amountKobo })),
    payment: {
      accountName: 'Int Onboard Academy',
      bankName: 'GTBank',
      accountNumber: '0123456789',
    },
    proprietorEmail: 'Owner@Int-Onboard.test',
  });

async function importList(
  csv: string,
  adjust: (m: RosterMapping) => RosterMapping = (m) => m,
  groupByPhone = true,
) {
  const uploaded = await inSchool(() => roster.upload(Buffer.from(csv, 'utf8')));
  const mapping = adjust(uploaded.suggestedMapping!);
  const preview = await inSchool(() => roster.preview(uploaded.id, mapping, groupByPhone));
  await inSchool(() => roster.confirm(uploaded.id, { mapping, groupByPhone, remember: true }));
  const outcome = await inSchool(() => importer.run(uploaded.id));
  return { uploaded, preview, outcome, summary: await inSchool(() => roster.status(uploaded.id)) };
}

beforeAll(async () => {
  await prisma.school.deleteMany({ where: { slug: { startsWith: 'int-onboard-' } } });
  await prisma.user.deleteMany({ where: { email: { endsWith: '@int-onboard.test' } } });
  operatorId = (
    await prisma.user.create({
      data: { email: 'ops@int-onboard.test', name: 'Ops', platformRole: 'OPERATOR' },
    })
  ).id;
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { OR: [{ schoolId }, { actorUserId: operatorId }] } });
  await prisma.school.deleteMany({ where: { slug: { startsWith: 'int-onboard-' } } });
  await prisma.user.deleteMany({ where: { email: { endsWith: '@int-onboard.test' } } });
  await Promise.all([prisma.$disconnect(), redis.quit()]);
  rmSync(root, { recursive: true, force: true });
});

describe('creating a school', () => {
  it('sets up the term, classes, fees, extras and payment details, assigns the operator, and invites the proprietor', async () => {
    const created = await asOperator(() => platform.create(newSchool()));
    expect(created.slug).toBe(SLUG);
    const school = await prisma.school.findUniqueOrThrow({
      where: { slug: SLUG },
      include: {
        terms: true,
        classes: true,
        classFees: true,
        feeItems: { include: { classes: true } },
        operatorAssignments: true,
        invites: true,
      },
    });
    schoolId = school.id;
    expect(school.settings).toEqual({
      paymentDetails: {
        accountName: 'Int Onboard Academy',
        bankName: 'GTBank',
        accountNumber: '0123456789',
      },
    });
    expect(school.terms).toHaveLength(1);
    expect(school.classes.sort((a, b) => a.sortOrder - b.sortOrder).map((c) => c.name)).toEqual(
      fx.classes.map((c) => c.name),
    );
    expect(school.classFees.reduce((n, f) => n + Number(f.amountKobo), 0)).toBe(
      fx.classes.reduce((n, c) => n + c.feeKobo, 0),
    );
    expect(school.feeItems.map((f) => f.classes.length)).toEqual(
      fx.feeItems.map(() => fx.classes.length),
    );
    expect(school.operatorAssignments.map((a) => a.userId)).toEqual([operatorId]);
    expect(school.invites).toMatchObject([
      { email: 'owner@int-onboard.test', role: 'PROPRIETOR', acceptedAt: null },
    ]);

    const preview = await auth.previewInvite(created.inviteUrl.split('/invite/')[1]!, '10.9.0.1');
    expect(preview).toEqual({
      schoolName: 'Int Onboard Academy',
      email: 'owner@int-onboard.test',
      role: 'PROPRIETOR',
      hasAccount: false,
    });
  });

  it('refuses a web address that is taken', async () => {
    await expect(asOperator(() => platform.create(newSchool()))).rejects.toThrow(ConflictException);
  });
});

describe('importing the student list', () => {
  it('suggests every column of a typical list', async () => {
    const uploaded = await inSchool(() => roster.upload(Buffer.from(rosterToCsv(fx), 'utf8')));
    expect(uploaded.mappingSource).toBe('GUESSED');
    expect(uploaded.suggestedMapping).toMatchObject({
      nameMode: 'SEPARATE',
      firstName: 1,
      middleName: 2,
      lastName: 3,
      className: 4,
      studentId: 0,
      familyCode: 5,
      openingBalance: 12,
    });
    expect(uploaded.suggestedMapping!.feeItems).toHaveLength(2);
  });

  it('creates every student, family, parent, enrolment, extra and arrears', async () => {
    const { preview, outcome, summary } = await importList(rosterToCsv(fx));
    expect(preview).toMatchObject({
      studentCount: fx.students.length,
      newStudents: fx.students.length,
      existingStudents: 0,
      familyCount: fx.families.length,
      siblingsBy: 'FAMILY_CODE',
      unknownClasses: [],
      badPhones: 0,
      skipped: [],
    });
    expect(outcome).toMatchObject({
      created: fx.students.length,
      updated: 0,
      families: fx.families.length,
    });
    expect(summary).toMatchObject({
      status: 'DONE',
      studentsCreated: fx.students.length,
      familiesCreated: fx.families.length,
    });

    const [students, families, guardians, enrolments, extras] = await Promise.all([
      prisma.student.count({ where: { schoolId } }),
      prisma.family.count({ where: { schoolId } }),
      prisma.guardian.findMany({
        where: { schoolId },
        select: { phoneEncrypted: true, phoneHash: true },
      }),
      prisma.enrolment.findMany({ where: { schoolId }, select: { openingBalanceKobo: true } }),
      prisma.enrolmentFeeItem.count({ where: { schoolId } }),
    ]);
    expect(students).toBe(fx.students.length);
    expect(families).toBe(fx.families.length);
    expect(guardians).toHaveLength(fx.guardians.length);
    // Phones are stored encrypted, with a lookup hash; never in the clear.
    expect(guardians.every((g) => g.phoneEncrypted?.startsWith('v1.') && g.phoneHash)).toBe(true);
    expect(enrolments.reduce((n, e) => n + Number(e.openingBalanceKobo), 0)).toBe(
      fx.students.reduce((n, s) => n + s.openingBalanceKobo, 0),
    );
    expect(extras).toBe(fx.students.reduce((n, s) => n + s.feeItemRefs.length, 0));
  }, 300_000);

  it('updates rather than duplicates when the same list comes again, and remembers the columns', async () => {
    const { uploaded, outcome } = await importList(rosterToCsv(fx));
    expect(uploaded.mappingSource).toBe('REMEMBERED');
    expect(outcome).toMatchObject({ created: 0, updated: fx.students.length, families: 0 });
    expect(await prisma.student.count({ where: { schoolId } })).toBe(fx.students.length);
    expect(await prisma.guardian.count({ where: { schoolId } })).toBe(fx.guardians.length);
  }, 300_000);

  it('finds brothers and sisters by a shared phone when there are no family codes', async () => {
    const other = await asOperator(() => platform.create(newSchool('int-onboard-phones')));
    const otherId = (await prisma.school.findUniqueOrThrow({ where: { slug: other.slug } })).id;
    const previous = schoolId;
    schoolId = otherId;
    try {
      const noCodes = (m: RosterMapping) => ({ ...m, familyCode: null });
      const apart = await inSchool(async () => {
        const up = await roster.upload(Buffer.from(rosterToCsv(fx), 'utf8'));
        return roster.preview(up.id, noCodes(up.suggestedMapping!), false);
      });
      expect(apart.siblingFamilies).toBe(0);
      const { preview, outcome } = await importList(rosterToCsv(fx), noCodes, true);
      expect(preview.siblingsBy).toBe('PHONE');
      const siblingFamilies = fx.families.filter(
        (f) => fx.students.filter((s) => s.familyRef === f.ref).length > 1,
      ).length;
      expect(preview.siblingFamilies).toBe(siblingFamilies);
      expect(outcome!.families).toBe(fx.families.length);
    } finally {
      schoolId = previous;
    }
  }, 300_000);

  it('reports rows it can’t place without importing them', async () => {
    const csv =
      'Name of Pupil,Class,Phone\r\nAda Obi,JSS 1,08031234567\r\nNoSurname,JSS 1,\r\nBola Ade,Primary 9,\r\nTunde Ojo,,\r\n';
    const uploaded = await inSchool(() => roster.upload(Buffer.from(csv, 'utf8')));
    const preview = await inSchool(() => roster.preview(uploaded.id, uploaded.suggestedMapping!));
    expect(preview).toMatchObject({
      studentCount: 1,
      unknownClasses: [{ text: 'Primary 9', rows: 1 }],
    });
    expect(preview.skipped.map((s) => [s.reason, s.rowNumbers])).toEqual([
      ['NO_NAME', [3]],
      ['NO_CLASS', [5]],
      ['UNKNOWN_CLASS', [4]],
    ]);
    expect(preview.rows.map((r) => r.problem)).toEqual([
      null,
      'NO_NAME',
      'UNKNOWN_CLASS',
      'NO_CLASS',
    ]);
    expect(preview.rows[0]!.guardians).toEqual([{ name: null, phoneMasked: '0803 *** 4567' }]);
  });
});

it('schema: a school’s dates and duplicate classes are checked', () => {
  const base = newSchool('int-onboard-schema');
  expect(
    createSchoolSchema.safeParse({
      ...base,
      term: { ...base.term, endsOn: asLocalDate('2026-01-01') },
    }).success,
  ).toBe(false);
  expect(
    createSchoolSchema.safeParse({
      ...base,
      classes: [...base.classes, { ...base.classes[0]!, feeKobo: toKobo(1) }],
    }).success,
  ).toBe(false);
});
