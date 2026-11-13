import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { asLocalDate } from '@feewise/shared';
import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/core/audit/audit.service';
import { SessionStore } from '../../src/core/auth/session-store';
import { LocalDiskBlobStore } from '../../src/core/files/blob-store';
import { FileStore } from '../../src/core/files/file-store';
import type { PrismaService } from '../../src/core/prisma.service';
import { redisConnectionOptions } from '../../src/core/redis.module';
import { runWithContext, type Role } from '../../src/core/request-context';
import { createTenantClient, TENANT_MODELS } from '../../src/core/tenant/tenant-db';
import { RetentionService } from '../../src/modules/admin/retention.service';
import {
  SchoolDeletionService,
  type PurgeSchoolJob,
} from '../../src/modules/admin/school-deletion.service';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const redis = new Redis({ ...redisConnectionOptions(process.env.REDIS_URL!), db: 15 });
const root = mkdtempSync(join(tmpdir(), 'feewise-purge-'));
const blobs = new LocalDiskBlobStore(root);
const db = createTenantClient(prisma);
const audit = new AuditService(prisma as unknown as PrismaService);
const sessions = new SessionStore(redis);
const files = new FileStore(db, blobs, randomBytes(32));
const jobs: PurgeSchoolJob[] = [];
const deletion = new SchoolDeletionService(
  db,
  prisma as unknown as PrismaService,
  sessions,
  audit,
  blobs,
  {
    add: async (_name: string, data: PurgeSchoolJob) => void jobs.push(data),
  },
);
const retention = new RetentionService(prisma as unknown as PrismaService, audit, blobs);

let schoolId: string;
let keepSchoolId: string;
let onlyHereId: string;
let alsoElsewhereId: string;
let operatorId: string;

const as = <T>(userId: string, role: Role, fn: () => PromiseLike<T>, school = schoolId) =>
  runWithContext(
    {
      requestId: 'int-test',
      userId,
      role,
      schoolId: school,
      platformRole: role === 'OPERATOR' ? 'OPERATOR' : null,
    },
    async () => await fn(),
  );
const blobPath = (storageKey: string) => join(root, ...storageKey.split('/'));

beforeAll(async () => {
  await prisma.school.deleteMany({ where: { slug: { startsWith: 'int-purge-' } } });
  await prisma.user.deleteMany({ where: { email: { endsWith: '@int-purge.test' } } });
  schoolId = (
    await prisma.school.create({ data: { name: 'Int Purge School', slug: 'int-purge-school' } })
  ).id;
  keepSchoolId = (
    await prisma.school.create({ data: { name: 'Int Purge Keep', slug: 'int-purge-keep' } })
  ).id;
  onlyHereId = (
    await prisma.user.create({ data: { email: 'only@int-purge.test', name: 'Only Here' } })
  ).id;
  alsoElsewhereId = (
    await prisma.user.create({ data: { email: 'both@int-purge.test', name: 'Both' } })
  ).id;
  operatorId = (
    await prisma.user.create({
      data: { email: 'ops@int-purge.test', name: 'Ops', platformRole: 'OPERATOR' },
    })
  ).id;
  await prisma.schoolMembership.createMany({
    data: [
      { schoolId, userId: onlyHereId, role: 'PROPRIETOR' },
      { schoolId, userId: alsoElsewhereId, role: 'BURSAR' },
      { schoolId: keepSchoolId, userId: alsoElsewhereId, role: 'BURSAR' },
    ],
  });
  await prisma.operatorAssignment.create({ data: { schoolId, userId: operatorId } });
  const family = await prisma.family.create({ data: { schoolId, displayName: 'Purge family' } });
  await prisma.student.create({
    data: { schoolId, familyId: family.id, firstName: 'Gone', lastName: 'Soon' },
  });
}, 120_000);

afterAll(async () => {
  await prisma.auditLog.deleteMany({
    where: {
      OR: [
        { schoolId: { in: [schoolId, keepSchoolId] } },
        { entityId: { in: [schoolId, keepSchoolId] } },
      ],
    },
  });
  await prisma.school.deleteMany({ where: { slug: { startsWith: 'int-purge-' } } });
  await prisma.user.deleteMany({ where: { email: { endsWith: '@int-purge.test' } } });
  await Promise.all([prisma.$disconnect(), redis.quit()]);
  rmSync(root, { recursive: true, force: true });
});

describe('delete everything', () => {
  it('needs the proprietor to ask, with the school’s name, before an operator can confirm', async () => {
    await expect(
      as(operatorId, 'OPERATOR', () => deletion.confirm('Int Purge School')),
    ).rejects.toThrow(ConflictException);
    await expect(as(onlyHereId, 'PROPRIETOR', () => deletion.request('Int Purge'))).rejects.toThrow(
      BadRequestException,
    );
    const asked = await as(onlyHereId, 'PROPRIETOR', () => deletion.request('  int purge school '));
    expect(asked).toMatchObject({ schoolName: 'Int Purge School', requestedByName: 'Only Here' });
    await expect(
      as(operatorId, 'OPERATOR', () => deletion.confirm('Wrong School')),
    ).rejects.toThrow(BadRequestException);
    expect(jobs).toEqual([]);
  });

  it('deletes files, every school row, its own accounts and their sessions, and leaves an audit entry', async () => {
    const stored = await as(onlyHereId, 'PROPRIETOR', () =>
      files.put({
        purpose: 'STATEMENT',
        data: Buffer.from('made-up statement'),
        mimeType: 'text/csv',
      }),
    );
    const storageKey = (await prisma.storedFile.findUniqueOrThrow({ where: { id: stored.id } }))
      .storageKey;
    expect(existsSync(blobPath(storageKey))).toBe(true);
    const onlyHereSession = await sessions.create(onlyHereId, null);
    const elsewhereSession = await sessions.create(alsoElsewhereId, null);
    const operatorSession = await sessions.create(operatorId, 'OPERATOR');

    await as(operatorId, 'OPERATOR', () => deletion.confirm('Int Purge School'));
    expect(jobs).toEqual([{ schoolId, userId: operatorId }]);
    await deletion.purge(schoolId, operatorId);

    expect(await prisma.school.findUnique({ where: { id: schoolId } })).toBeNull();
    for (const model of TENANT_MODELS) {
      const delegate = (
        prisma as unknown as Record<string, { count(args: unknown): Promise<number> }>
      )[model.charAt(0).toLowerCase() + model.slice(1)]!;
      expect(await delegate.count({ where: { schoolId } }), model).toBe(0);
    }
    expect(existsSync(blobPath(storageKey))).toBe(false);

    expect(await prisma.user.findUnique({ where: { id: onlyHereId } })).toBeNull();
    expect(await prisma.user.findUnique({ where: { id: alsoElsewhereId } })).not.toBeNull();
    expect(await prisma.user.findUnique({ where: { id: operatorId } })).not.toBeNull();
    expect(await sessions.touch(onlyHereSession)).toBeNull();
    expect(await sessions.touch(elsewhereSession)).toBeNull();
    // Operators aren't part of the school, so they stay signed in.
    expect(await sessions.touch(operatorSession)).not.toBeNull();

    const entry = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'school.deleted', entityId: schoolId },
    });
    expect(entry).toMatchObject({ schoolId: null, actorUserId: operatorId });
    expect(entry.meta).toEqual({
      schoolName: 'Int Purge School',
      files: 1,
      students: 1,
      transactions: 0,
      accountsRemoved: 1,
    });
    // The school's own history stays: who asked, who confirmed.
    expect(
      await prisma.auditLog.count({
        where: { schoolId, action: { in: ['school.delete_request', 'school.delete_confirm'] } },
      }),
    ).toBe(2);
  });

  it('never deletes a school nobody asked to delete', async () => {
    await expect(deletion.purge(keepSchoolId, operatorId)).rejects.toThrow(
      'Refusing to delete a school without a request',
    );
    expect(await prisma.school.findUnique({ where: { id: keepSchoolId } })).not.toBeNull();
  });
});

describe('retention', () => {
  it('deletes uploaded files whose date has passed, and keeps the rest', async () => {
    const put = (deleteAfter: string) =>
      as(
        alsoElsewhereId,
        'BURSAR',
        () =>
          files.put({
            purpose: 'STATEMENT',
            data: randomBytes(16),
            mimeType: 'text/csv',
            deleteAfter: asLocalDate(deleteAfter),
          }),
        keepSchoolId,
      );
    const due = await put('2026-10-01');
    const later = await put('2027-12-31');

    expect(await retention.run(asLocalDate('2026-10-24'))).toEqual({ files: 1 });
    expect(await prisma.storedFile.findUnique({ where: { id: due.id } })).toBeNull();
    expect(await prisma.storedFile.findUnique({ where: { id: later.id } })).not.toBeNull();
    expect(
      await prisma.auditLog.count({
        where: { schoolId: keepSchoolId, action: 'file.retention_delete' },
      }),
    ).toBe(1);
  });
});
