import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type { DeleteRequest } from '@feewise/shared';
import { AuditService } from '../../core/audit/audit.service';
import { SessionStore } from '../../core/auth/session-store';
import { BLOB_STORE } from '../../core/files/file-store';
import type { BlobStore } from '../../core/files/blob-store';
import { PrismaService } from '../../core/prisma.service';
import { currentContext, requireSchoolId } from '../../core/request-context';
import { TENANT_DB, type TenantDb } from '../../core/tenant/tenant-db';
import { QUEUES } from '../../queues';

export type PurgeSchoolJob = { schoolId: string; userId: string | null };
export type PurgeQueue = {
  add(
    name: string,
    data: PurgeSchoolJob,
    options?: { removeOnComplete?: number; removeOnFail?: number },
  ): Promise<unknown>;
};

const sameName = (typed: string, actual: string) =>
  typed.trim().toLowerCase() === actual.trim().toLowerCase();

/**
 * "Delete everything" (PLAN.md §9). The proprietor asks by typing the school's name; an assigned operator confirms by
 * typing it again; then a job deletes the files, every school row, and the sessions of its people.
 */
@Injectable()
export class SchoolDeletionService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    private readonly prisma: PrismaService,
    private readonly sessions: SessionStore,
    private readonly audit: AuditService,
    @Inject(BLOB_STORE) private readonly blobs: BlobStore,
    @InjectQueue(QUEUES.purgeSchool) private readonly queue: PurgeQueue,
  ) {}

  async status(): Promise<DeleteRequest> {
    const school = await this.db.school.findFirstOrThrow({
      select: { name: true, deleteRequestedAt: true, deleteRequestedById: true },
    });
    const by = school.deleteRequestedById
      ? await this.prisma.user.findUnique({
          where: { id: school.deleteRequestedById },
          select: { name: true },
        })
      : null;
    return {
      schoolName: school.name,
      requestedAt: school.deleteRequestedAt?.toISOString() ?? null,
      requestedByName: by?.name ?? null,
    };
  }

  async request(typedName: string): Promise<DeleteRequest> {
    const school = await this.db.school.findFirstOrThrow({ select: { id: true, name: true } });
    if (!sameName(typedName, school.name))
      throw new BadRequestException('Type the school’s name exactly as shown to confirm.');
    await this.db.school.update({
      where: { id: school.id },
      data: {
        deleteRequestedAt: new Date(),
        deleteRequestedById: currentContext()?.userId ?? null,
      },
    });
    await this.audit.record({
      action: 'school.delete_request',
      entityType: 'School',
      entityId: school.id,
    });
    return this.status();
  }

  async cancel(): Promise<DeleteRequest> {
    const school = await this.db.school.findFirstOrThrow({ select: { id: true } });
    await this.db.school.update({
      where: { id: school.id },
      data: { deleteRequestedAt: null, deleteRequestedById: null },
    });
    await this.audit.record({
      action: 'school.delete_cancel',
      entityType: 'School',
      entityId: school.id,
    });
    return this.status();
  }

  async confirm(typedName: string): Promise<{ queued: true }> {
    const school = await this.db.school.findFirstOrThrow({
      select: { id: true, name: true, deleteRequestedAt: true },
    });
    if (!school.deleteRequestedAt)
      throw new ConflictException('The proprietor has to ask for this first.');
    if (!sameName(typedName, school.name))
      throw new BadRequestException('Type the school’s name exactly as shown to confirm.');
    const userId = currentContext()?.userId ?? null;
    await this.audit.record({
      action: 'school.delete_confirm',
      entityType: 'School',
      entityId: school.id,
    });
    await this.queue.add(
      'purge',
      { schoolId: requireSchoolId(), userId },
      { removeOnComplete: 10, removeOnFail: 50 },
    );
    return { queued: true };
  }

  /** The job. Platform client throughout: the school, and its scoped context, are what's being removed. */
  async purge(schoolId: string, actorUserId: string | null): Promise<void> {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { id: true, name: true, deleteRequestedAt: true },
    });
    if (!school) return;
    if (!school.deleteRequestedAt) throw new Error('Refusing to delete a school without a request');

    const [files, memberships, students, transactions] = await Promise.all([
      this.prisma.storedFile.findMany({ where: { schoolId }, select: { storageKey: true } }),
      this.prisma.schoolMembership.findMany({ where: { schoolId }, select: { userId: true } }),
      this.prisma.student.count({ where: { schoolId } }),
      this.prisma.transaction.count({ where: { schoolId } }),
    ]);

    // Files first: if this fails part-way, the rows still point at what's left and the job can run again.
    for (const file of files) await this.blobs.remove(file.storageKey);
    // Every school-owned table cascades from the school row, so this is one statement and one transaction.
    await this.prisma.school.delete({ where: { id: schoolId } });

    // The school's own people are signed out; assigned operators keep working in their other schools.
    for (const userId of new Set(memberships.map((m) => m.userId)))
      await this.sessions.revokeAllForUser(userId);
    // Accounts that belonged only to this school go too; operators and people in other schools stay.
    const removedUsers = await this.prisma.user.deleteMany({
      where: {
        id: { in: memberships.map((m) => m.userId) },
        platformRole: null,
        memberships: { none: {} },
      },
    });

    await this.audit.record({
      action: 'school.deleted',
      entityType: 'School',
      entityId: schoolId,
      schoolId: null,
      actorUserId,
      meta: {
        schoolName: school.name,
        files: files.length,
        students,
        transactions,
        accountsRemoved: removedUsers.count,
      },
    });
  }
}
