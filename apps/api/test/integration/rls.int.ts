import { Prisma, PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runWithContext } from '../../src/core/request-context';
import { createTenantClient, tenantTransaction } from '../../src/core/tenant/tenant-db';

// Row-level security, the backstop behind the scoped client (PLAN.md §9). The app's client connects as the restricted
// `feewise_app` role; these tests go around the scoped client to show Postgres itself refuses other schools' rows.

const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const appRole = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_APP_TEST });
const db = createTenantClient(appRole);

type Seeded = { schoolId: string; familyId: string; studentId: string };
let a: Seeded;
let b: Seeded;

const inSchool = <T>(schoolId: string, fn: () => PromiseLike<T>) =>
  runWithContext(
    { requestId: 'int-test', userId: null, role: null, schoolId, platformRole: null },
    async () => await fn(),
  );

async function seedSchool(slug: string): Promise<Seeded> {
  const school = await owner.school.create({ data: { name: `Test ${slug}`, slug } });
  const family = await owner.family.create({
    data: { schoolId: school.id, displayName: 'Test family' },
  });
  const student = await owner.student.create({
    data: { schoolId: school.id, familyId: family.id, firstName: 'Test', lastName: slug },
  });
  return { schoolId: school.id, familyId: family.id, studentId: student.id };
}

/** A transaction on the restricted role with app.school_id set, as the scoped client does, but with raw SQL. */
const asSchool = <T>(schoolId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
  appRole.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.school_id', ${schoolId}, true)`;
      return fn(tx);
    },
    // Generous: on a busy laptop a short transaction can take longer than Prisma's 5-second default.
    { timeout: 30_000 },
  );

beforeAll(async () => {
  expect(
    process.env.DATABASE_URL_APP_TEST,
    'DATABASE_URL_APP_TEST is not set (see .env.example)',
  ).toBeTruthy();
  await owner.school.deleteMany({ where: { slug: { startsWith: 'int-rls-' } } });
  a = await seedSchool('int-rls-a');
  b = await seedSchool('int-rls-b');
});

afterAll(async () => {
  await owner.school.deleteMany({ where: { slug: { startsWith: 'int-rls-' } } });
  await Promise.all([owner.$disconnect(), appRole.$disconnect()]);
});

describe('the scoped client on the restricted role', () => {
  it('works end to end for the current school', async () => {
    expect((await inSchool(a.schoolId, () => db.student.findMany())).map((s) => s.id)).toEqual([
      a.studentId,
    ]);
    const created = await inSchool(a.schoolId, () =>
      tenantTransaction(db, (tx) =>
        tx.student.create({
          data: {
            schoolId: a.schoolId,
            familyId: a.familyId,
            firstName: 'In',
            lastName: 'Transaction',
          },
        }),
      ),
    );
    expect(created.schoolId).toBe(a.schoolId);
  });
});

describe('Postgres row-level security', () => {
  it('shows nothing when no school is set', async () => {
    const [row] = await appRole.$queryRaw<
      Array<{ n: bigint }>
    >`SELECT count(*) AS n FROM students WHERE last_name LIKE 'int-rls-%'`;
    expect(row!.n).toBe(0n);
  });

  it('shows only the school that is set, even to a query with no school filter', async () => {
    const rows = await asSchool(
      a.schoolId,
      (tx) =>
        tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id::text FROM students WHERE last_name LIKE 'int-rls-%'`,
    );
    expect(rows.map((r) => r.id)).toEqual([a.studentId]);
  });

  it('refuses to write a row into another school', async () => {
    await expect(
      asSchool(
        a.schoolId,
        (
          tx,
        ) => tx.$executeRaw`INSERT INTO students (id, school_id, family_id, first_name, last_name, updated_at)
        VALUES (gen_random_uuid(), ${b.schoolId}::uuid, ${b.familyId}::uuid, 'Sneaky', 'Insert', now())`,
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('cannot change or delete another school’s rows', async () => {
    expect(
      await asSchool(
        a.schoolId,
        (tx) =>
          tx.$executeRaw`UPDATE students SET first_name = 'Hacked' WHERE id = ${b.studentId}::uuid`,
      ),
    ).toBe(0);
    expect(
      await asSchool(
        a.schoolId,
        (tx) => tx.$executeRaw`DELETE FROM students WHERE id = ${b.studentId}::uuid`,
      ),
    ).toBe(0);
    // Moving one of its own rows into the other school is refused too.
    await expect(
      asSchool(
        a.schoolId,
        (tx) =>
          tx.$executeRaw`UPDATE students SET school_id = ${b.schoolId}::uuid WHERE id = ${a.studentId}::uuid`,
      ),
    ).rejects.toThrow(/row-level security/);
    expect((await owner.student.findUniqueOrThrow({ where: { id: b.studentId } })).firstName).toBe(
      'Test',
    );
  });

  it('gives the restricted role no access to accounts or the audit log', async () => {
    await expect(
      asSchool(a.schoolId, (tx) => tx.$queryRaw`SELECT count(*) FROM users`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asSchool(a.schoolId, (tx) => tx.$queryRaw`SELECT count(*) FROM audit_logs`),
    ).rejects.toThrow(/permission denied/);
  });

  it('covers every school-owned table', async () => {
    // A new table with school_id must get a policy in its migration; this catches one that didn't.
    const uncovered = await owner.$queryRaw<Array<{ table_name: string }>>`
      SELECT c.table_name FROM information_schema.columns c
      JOIN pg_class t ON t.relname = c.table_name AND t.relnamespace = 'public'::regnamespace
      WHERE c.table_schema = 'public' AND c.column_name = 'school_id' AND c.table_name <> 'audit_logs'
        AND (NOT t.relrowsecurity OR NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.tablename = c.table_name AND 'feewise_app' = ANY (p.roles)))`;
    expect(uncovered).toEqual([]);
  });
});
