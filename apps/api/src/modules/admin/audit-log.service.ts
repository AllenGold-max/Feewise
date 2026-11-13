import { Injectable } from '@nestjs/common';
import type { AuditEntryView, AuditPage, AuditQuery } from '@feewise/shared';
import { AuditService } from '../../core/audit/audit.service';
import { PrismaService } from '../../core/prisma.service';
import { requireSchoolId } from '../../core/request-context';

/** The operator's view of who viewed or changed what in a school. The audit log is outside the school-scoped client. */
@Injectable()
export class AuditLogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async page(query: AuditQuery): Promise<AuditPage> {
    const operatorIds = (
      await this.prisma.user.findMany({ where: { platformRole: 'OPERATOR' }, select: { id: true } })
    ).map((u) => u.id);
    const where = {
      schoolId: requireSchoolId(),
      ...(query.action ? { action: query.action } : {}),
      ...(query.by === 'operator' ? { actorUserId: { in: operatorIds } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: { at: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    const actorIds = [
      ...new Set(rows.map((r) => r.actorUserId).filter((id): id is string => id !== null)),
    ];
    const actors = new Map(
      (
        await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, name: true },
        })
      ).map((u) => [u.id, u.name]),
    );
    // Recorded after reading, so the page doesn't show its own viewing.
    await this.audit.record({
      action: 'audit.view',
      entityType: 'School',
      entityId: where.schoolId,
      meta: { page: query.page },
    });
    return {
      total,
      page: query.page,
      pageSize: query.pageSize,
      items: rows.map((r): AuditEntryView => ({
        id: r.id,
        at: r.at.toISOString(),
        action: r.action,
        actorName: r.actorUserId ? (actors.get(r.actorUserId) ?? 'A removed user') : null,
        byOperator: r.actorUserId !== null && operatorIds.includes(r.actorUserId),
        entityType: r.entityType,
        entityId: r.entityId,
        meta: (r.meta ?? {}) as AuditEntryView['meta'],
      })),
    };
  }
}
