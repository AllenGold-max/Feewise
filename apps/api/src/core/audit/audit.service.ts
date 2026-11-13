import { Global, Injectable, Module } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { currentContext } from '../request-context';

/** IDs, counts and codes only. Never names, phones, narrations or amounts tied to a person (CLAUDE.md). */
export type AuditMeta = Record<string, string | number | boolean | null>;

export type AuditEntry = {
  /** Dotted verb, e.g. "statement.upload", "statement.view", "mapping.save". */
  action: string;
  entityType: string;
  entityId?: string | null;
  meta?: AuditMeta;
  /** Overrides for entries made outside a signed-in request: sign-in itself, and platform-level actions. */
  actorUserId?: string | null;
  schoolId?: string | null;
};

/**
 * Append-only record of who viewed or changed what. Uses the raw client because entries must outlive a
 * school's "delete everything". If recording fails the action fails too: no unaudited access.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry): Promise<void> {
    const context = currentContext();
    await this.prisma.auditLog.create({
      data: {
        schoolId: entry.schoolId !== undefined ? entry.schoolId : (context?.schoolId ?? null),
        actorUserId:
          entry.actorUserId !== undefined ? entry.actorUserId : (context?.userId ?? null),
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        requestId: context?.requestId ?? null,
        meta: entry.meta ?? {},
      },
    });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
