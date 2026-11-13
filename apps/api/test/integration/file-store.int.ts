import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NotFoundException } from '@nestjs/common';
import { asLocalDate } from '@feewise/shared';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalDiskBlobStore } from '../../src/core/files/blob-store';
import { FileStore } from '../../src/core/files/file-store';
import { runWithContext } from '../../src/core/request-context';
import { createTenantClient } from '../../src/core/tenant/tenant-db';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const root = mkdtempSync(join(tmpdir(), 'feewise-files-'));
const files = new FileStore(
  createTenantClient(prisma),
  new LocalDiskBlobStore(root),
  randomBytes(32),
);
const statement = Buffer.from(
  'Trans. Date,Remarks\r\n01-Sep-2026,NIP TRANSFER FROM FOLASADE BAKARE / MUMMY TOBI\r\n',
);

let schoolA: string;
let schoolB: string;
const inSchool = <T>(schoolId: string, fn: () => PromiseLike<T>) =>
  runWithContext(
    { requestId: 'int-test', userId: null, role: null, schoolId, platformRole: null },
    async () => await fn(),
  );

beforeAll(async () => {
  await prisma.school.deleteMany({ where: { slug: { startsWith: 'int-files-' } } });
  schoolA = (await prisma.school.create({ data: { name: 'Files A', slug: 'int-files-a' } })).id;
  schoolB = (await prisma.school.create({ data: { name: 'Files B', slug: 'int-files-b' } })).id;
});

afterAll(async () => {
  await prisma.school.deleteMany({ where: { slug: { startsWith: 'int-files-' } } });
  await prisma.$disconnect();
  rmSync(root, { recursive: true, force: true });
});

describe('FileStore', () => {
  it('stores only ciphertext on disk and gives the original back', async () => {
    const put = await inSchool(schoolA, () =>
      files.put({
        purpose: 'STATEMENT',
        data: statement,
        mimeType: 'text/csv',
        deleteAfter: asLocalDate('2027-12-18'),
      }),
    );
    const row = await prisma.storedFile.findUniqueOrThrow({ where: { id: put.id } });
    expect(row.schoolId).toBe(schoolA);
    expect(row.sizeBytes).toBe(statement.length);
    expect(row.deleteAfter?.toISOString().slice(0, 10)).toBe('2027-12-18');

    const onDisk = readFileSync(join(root, row.storageKey));
    expect(onDisk.includes(Buffer.from('MUMMY TOBI'))).toBe(false);

    const back = await inSchool(schoolA, () => files.get(put.id));
    expect(back.equals(statement)).toBe(true);
  });

  it('refuses a file whose bytes were changed on disk', async () => {
    const put = await inSchool(schoolA, () =>
      files.put({ purpose: 'STATEMENT', data: statement, mimeType: 'text/csv' }),
    );
    const row = await prisma.storedFile.findUniqueOrThrow({ where: { id: put.id } });
    const path = join(root, row.storageKey);
    const bytes = readFileSync(path);
    bytes[0] = bytes[0]! ^ 0xff;
    writeFileSync(path, bytes);
    await expect(inSchool(schoolA, () => files.get(put.id))).rejects.toThrow();
  });

  it('never hands one school another school’s file', async () => {
    const put = await inSchool(schoolA, () =>
      files.put({ purpose: 'STATEMENT', data: statement, mimeType: 'text/csv' }),
    );
    await expect(inSchool(schoolB, () => files.get(put.id))).rejects.toThrow(NotFoundException);
  });

  it('removes the record and the bytes', async () => {
    const put = await inSchool(schoolA, () =>
      files.put({ purpose: 'STATEMENT', data: statement, mimeType: 'text/csv' }),
    );
    const row = await prisma.storedFile.findUniqueOrThrow({ where: { id: put.id } });
    await inSchool(schoolA, () => files.remove(put.id));
    expect(await prisma.storedFile.findUnique({ where: { id: put.id } })).toBeNull();
    expect(() => readFileSync(join(root, row.storageKey))).toThrow();
  });
});
