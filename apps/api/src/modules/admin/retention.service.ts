import { Inject, Injectable } from '@nestjs/common';
import { lagosToday, toDbDate } from '@feewise/shared';
import { AuditService } from '../../core/audit/audit.service';
import type { BlobStore } from '../../core/files/blob-store';
import { BLOB_STORE } from '../../core/files/file-store';
import { PrismaService } from '../../core/prisma.service';

/** Deletes uploaded files whose retention date has passed (PLAN.md §2.6). The parsed transactions stay. */
@Injectable()
export class RetentionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(BLOB_STORE) private readonly blobs: BlobStore,
  ) {}

  async run(today = lagosToday()): Promise<{ files: number }> {
    const due = await this.prisma.storedFile.findMany({
      where: { deleteAfter: { lte: toDbDate(today) } },
      select: { id: true, schoolId: true, storageKey: true },
    });
    const bySchool = new Map<string, number>();
    for (const file of due) {
      await this.blobs.remove(file.storageKey);
      // The statement import keeps its rows; its fileId becomes null (onDelete: SetNull).
      await this.prisma.storedFile.delete({ where: { id: file.id } });
      bySchool.set(file.schoolId, (bySchool.get(file.schoolId) ?? 0) + 1);
    }
    for (const [schoolId, files] of bySchool) {
      await this.audit.record({
        action: 'file.retention_delete',
        entityType: 'StoredFile',
        schoolId,
        actorUserId: null,
        meta: { files },
      });
    }
    return { files: due.length };
  }
}
