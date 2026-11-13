import { createHash, randomUUID } from 'node:crypto';
import { Global, Module, NotFoundException } from '@nestjs/common';
import { toDbDate, type LocalDate } from '@feewise/shared';
import type { FilePurpose } from '@prisma/client';
import { parseKey } from '../crypto/field-cipher';
import { ENV, type Env } from '../env';
import { currentContext, requireSchoolId } from '../request-context';
import { TENANT_DB, type TenantDb } from '../tenant/tenant-db';
import { LocalDiskBlobStore, type BlobStore } from './blob-store';
import { openBlob, sealBlob } from './envelope';

/** The raw blob store, for platform jobs (purge, retention) that delete ciphertext across schools. */
export const BLOB_STORE = Symbol('BLOB_STORE');

export type PutFileInput = {
  purpose: FilePurpose;
  data: Buffer;
  mimeType: string;
  /** Retention: the file is deleted after this date (PLAN.md §2.6). */
  deleteAfter?: LocalDate | null;
};

export type PutFileResult = { id: string; sha256: string; sizeBytes: number };

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/**
 * The only way uploads are stored (CLAUDE.md): encrypted before they reach the blob store, recorded as a
 * StoredFile in the current school, and checked against their hash when read back.
 */
export class FileStore {
  constructor(
    private readonly db: TenantDb,
    private readonly blobs: BlobStore,
    private readonly masterKey: Buffer,
  ) {}

  async put(input: PutFileInput): Promise<PutFileResult> {
    const schoolId = requireSchoolId();
    const id = randomUUID();
    const storageKey = `${schoolId}/${id}.bin`;
    const sealed = sealBlob(input.data, this.masterKey);
    const hash = sha256(input.data);

    await this.blobs.write(storageKey, sealed.ciphertext);
    try {
      await this.db.storedFile.create({
        data: {
          id,
          schoolId,
          purpose: input.purpose,
          storageKey,
          wrappedDataKey: sealed.wrappedDataKey,
          iv: sealed.iv,
          authTag: sealed.authTag,
          sha256: hash,
          mimeType: input.mimeType,
          sizeBytes: input.data.length,
          deleteAfter: input.deleteAfter ? toDbDate(input.deleteAfter) : null,
          createdById: currentContext()?.userId ?? null,
        },
      });
    } catch (error) {
      await this.blobs.remove(storageKey);
      throw error;
    }
    return { id, sha256: hash, sizeBytes: input.data.length };
  }

  async get(fileId: string): Promise<Buffer> {
    const file = await this.db.storedFile.findUnique({ where: { id: fileId } });
    if (!file) throw new NotFoundException("We couldn't find that file.");
    const ciphertext = await this.blobs.read(file.storageKey);
    const data = openBlob(
      { ciphertext, iv: file.iv, authTag: file.authTag, wrappedDataKey: file.wrappedDataKey },
      this.masterKey,
    );
    if (sha256(data) !== file.sha256) throw new Error('Stored file failed its integrity check');
    return data;
  }

  async remove(fileId: string): Promise<void> {
    const file = await this.db.storedFile.findUnique({
      where: { id: fileId },
      select: { storageKey: true },
    });
    if (!file) return;
    await this.db.storedFile.delete({ where: { id: fileId } });
    await this.blobs.remove(file.storageKey);
  }
}

@Global()
@Module({
  providers: [
    {
      provide: BLOB_STORE,
      inject: [ENV],
      useFactory: (env: Env): BlobStore => new LocalDiskBlobStore(env.FILE_STORAGE_DIR),
    },
    {
      provide: FileStore,
      inject: [TENANT_DB, BLOB_STORE, ENV],
      useFactory: (db: TenantDb, blobs: BlobStore, env: Env) =>
        new FileStore(db, blobs, parseKey(env.FILE_MASTER_KEY, 'FILE_MASTER_KEY')),
    },
  ],
  exports: [FileStore, BLOB_STORE],
})
export class FilesModule {}
