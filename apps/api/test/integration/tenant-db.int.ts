import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { requireSchoolId, runWithContext } from '../../src/core/request-context';
import { createTenantClient } from '../../src/core/tenant/tenant-db';
import { TenantViolation } from '../../src/core/tenant/tenant-scope';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const db = createTenantClient(prisma);

type Seeded = { schoolId: string; familyId: string; studentId: string };
let a: Seeded;
let b: Seeded;

// Prisma queries are lazy: they run when awaited, so the await must happen inside the context.
const inSchool = <T>(schoolId: string, fn: () => PromiseLike<T>) =>
  runWithContext(
    { requestId: 'int-test', userId: null, role: null, schoolId, platformRole: null },
    async () => await fn(),
  );

async function seedSchool(slug: string, lastName: string): Promise<Seeded> {
  const school = await prisma.school.create({ data: { name: `Test ${slug}`, slug } });
  const family = await prisma.family.create({
    data: { schoolId: school.id, displayName: `${lastName} family` },
  });
  const student = await prisma.student.create({
    data: { schoolId: school.id, familyId: family.id, firstName: 'Test', lastName },
  });
  return { schoolId: school.id, familyId: family.id, studentId: student.id };
}

beforeAll(async () => {
  await prisma.school.deleteMany({ where: { slug: { startsWith: 'int-tenant-' } } });
  a = await seedSchool('int-tenant-a', 'Alpha');
  b = await seedSchool('int-tenant-b', 'Bravo');
});

afterAll(async () => {
  await prisma.school.deleteMany({ where: { slug: { startsWith: 'int-tenant-' } } });
  await prisma.$disconnect();
});

describe('tenant-scoped client against Postgres', () => {
  it('lists only the current school’s rows', async () => {
    const students = await inSchool(a.schoolId, () => db.student.findMany());
    expect(students.map((s) => s.id)).toEqual([a.studentId]);
  });

  it('cannot read another school’s row by id', async () => {
    const found = await inSchool(a.schoolId, () =>
      db.student.findUnique({ where: { id: b.studentId } }),
    );
    expect(found).toBeNull();
  });

  it('cannot update or delete another school’s row by id', async () => {
    // P2025 = "record not found": the row is invisible from school A, not merely refused.
    await expect(
      inSchool(a.schoolId, () =>
        db.student.update({ where: { id: b.studentId }, data: { firstName: 'Hacked' } }),
      ),
    ).rejects.toMatchObject({ code: 'P2025' });
    await expect(
      inSchool(a.schoolId, () => db.student.delete({ where: { id: b.studentId } })),
    ).rejects.toMatchObject({
      code: 'P2025',
    });

    const untouched = await prisma.student.findUniqueOrThrow({ where: { id: b.studentId } });
    expect(untouched.firstName).toBe('Test');
  });

  it('bulk updates and deletes stay inside the school', async () => {
    const updated = await inSchool(a.schoolId, () =>
      db.student.updateMany({ data: { middleName: 'Scoped' } }),
    );
    expect(updated.count).toBe(1);
    const other = await prisma.student.findUniqueOrThrow({ where: { id: b.studentId } });
    expect(other.middleName).toBeNull();

    const deleted = await inSchool(a.schoolId, () => db.payerAlias.deleteMany());
    expect(deleted.count).toBe(0);
  });

  it('creates rows in the current school, and refuses rows aimed at another', async () => {
    const created = await inSchool(a.schoolId, () =>
      db.student.create({
        data: {
          schoolId: requireSchoolId(),
          familyId: a.familyId,
          firstName: 'New',
          lastName: 'Alpha',
        },
      }),
    );
    expect(created.schoolId).toBe(a.schoolId);

    await expect(
      inSchool(a.schoolId, () =>
        db.student.create({
          data: {
            schoolId: b.schoolId,
            familyId: b.familyId,
            firstName: 'Sneaky',
            lastName: 'Bravo',
          },
        }),
      ),
    ).rejects.toThrow(TenantViolation);
  });

  it('counts only the current school', async () => {
    expect(await inSchool(b.schoolId, () => db.student.count())).toBe(1);
  });

  it('sees only its own School row', async () => {
    const schools = await inSchool(a.schoolId, () => db.school.findMany());
    expect(schools.map((s) => s.id)).toEqual([a.schoolId]);
  });

  it('refuses platform tables and queries made outside a request', async () => {
    await expect(inSchool(a.schoolId, () => db.user.count())).rejects.toThrow(TenantViolation);
    await expect(db.student.findMany()).rejects.toThrow(TenantViolation);
  });

  it('fails closed when a query built inside a request is awaited after it', async () => {
    const lazy = runWithContext(
      { requestId: 'int-test', userId: null, role: null, schoolId: a.schoolId, platformRole: null },
      () => db.student.findMany(),
    );
    await expect(lazy).rejects.toThrow(TenantViolation);
  });
});
