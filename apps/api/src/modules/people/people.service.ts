import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  CreatedInvite,
  CreateInvite,
  Member,
  OperatorMember,
  People,
  PendingInvite,
} from '@feewise/shared';
import { AuditService } from '../../core/audit/audit.service';
import { newInviteToken } from '../../core/auth/invite-token';
import { SessionStore } from '../../core/auth/session-store';
import { ENV, type Env } from '../../core/env';
import { PrismaService } from '../../core/prisma.service';
import { currentContext, requireSchoolId } from '../../core/request-context';
import { daysFrom, operatorAccess } from '../../core/tenant/operator-access';
import { TENANT_DB, type TenantDb } from '../../core/tenant/tenant-db';

/**
 * Who can use a school, and invitations. Memberships and invites go through the school-scoped client; names and
 * emails live on user accounts, which only the platform client can read (the restricted role has no access to them).
 */
@Injectable()
export class PeopleService {
  private readonly webOrigin: string;

  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    private readonly prisma: PrismaService,
    private readonly sessions: SessionStore,
    private readonly audit: AuditService,
    @Inject(ENV) env: Env,
  ) {
    this.webOrigin = env.WEB_ORIGINS.split(',')[0]!.trim();
  }

  async list(): Promise<People> {
    const [memberships, assignments, invites] = await Promise.all([
      this.db.schoolMembership.findMany({ select: { userId: true, role: true } }),
      this.db.operatorAssignment.findMany({
        select: { userId: true, status: true, expiresAt: true, requestedAt: true },
      }),
      this.db.invite.findMany({
        where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    const users = await this.prisma.user.findMany({
      where: {
        id: { in: [...memberships.map((m) => m.userId), ...assignments.map((a) => a.userId)] },
        disabledAt: null,
      },
      select: { id: true, name: true, email: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    const me = currentContext()?.userId ?? null;
    const member = (userId: string, role: Member['role']): Member[] => {
      const u = byId.get(userId);
      return u ? [{ userId, name: u.name, email: u.email, role, isYou: userId === me }] : [];
    };
    const order = { PROPRIETOR: 0, BURSAR: 1, OPERATOR: 2 } as const;
    const role = currentContext()?.role;
    await this.audit.record({
      action: 'people.view',
      entityType: 'School',
      entityId: requireSchoolId(),
    });
    return {
      members: memberships
        .flatMap((m) => member(m.userId, m.role))
        .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name)),
      operators: assignments.flatMap((a): OperatorMember[] => {
        const u = byId.get(a.userId);
        return u
          ? [
              {
                userId: a.userId,
                name: u.name,
                email: u.email,
                access: operatorAccess(a),
                requestedAt: a.requestedAt.toISOString(),
              },
            ]
          : [];
      }),
      invites: invites.map(pending),
      canManage: role === 'OPERATOR' || role === 'PROPRIETOR',
      canDecideOperators: role === 'PROPRIETOR',
    };
  }

  /** The proprietor lets an operator in, for a limited time (PLAN.md §9). */
  async approveOperator(userId: string, days: number): Promise<void> {
    const assignment = await this.operatorAssignment(userId);
    const now = new Date();
    await this.db.operatorAssignment.update({
      where: { id: assignment.id },
      data: {
        status: 'ACTIVE',
        expiresAt: daysFrom(now, days),
        decidedById: currentContext()?.userId ?? null,
        decidedAt: now,
      },
    });
    await this.audit.record({
      action: 'operator.access_approve',
      entityType: 'User',
      entityId: userId,
      meta: { days },
    });
  }

  /** Declining a request and removing access both stop the operator at once; they can ask again later. */
  async endOperatorAccess(userId: string, how: 'DECLINED' | 'REMOVED'): Promise<void> {
    const assignment = await this.operatorAssignment(userId);
    if (how === 'DECLINED' && assignment.status !== 'PENDING')
      throw new ConflictException('There’s no request to decline.');
    await this.db.operatorAssignment.update({
      where: { id: assignment.id },
      data: {
        status: how,
        expiresAt: null,
        decidedById: currentContext()?.userId ?? null,
        decidedAt: new Date(),
      },
    });
    await this.audit.record({
      action: how === 'DECLINED' ? 'operator.access_decline' : 'operator.access_remove',
      entityType: 'User',
      entityId: userId,
    });
  }

  private async operatorAssignment(userId: string) {
    const assignment = await this.db.operatorAssignment.findFirst({ where: { userId } });
    if (!assignment) throw new NotFoundException('That operator isn’t assigned to this school.');
    return assignment;
  }

  async invite(input: CreateInvite): Promise<CreatedInvite> {
    const schoolId = requireSchoolId();
    const existing = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true, platformRole: true },
    });
    if (existing?.platformRole === 'OPERATOR')
      throw new BadRequestException(
        'That email belongs to a Feewise operator, who can’t be invited to a school.',
      );
    if (
      existing &&
      (await this.db.schoolMembership.count({ where: { userId: existing.id } })) > 0
    ) {
      throw new ConflictException('That person already uses Feewise for this school.');
    }

    // One live invite per email: a new one replaces any earlier link.
    await this.db.invite.updateMany({
      where: { email: input.email, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const { token, tokenHash, expiresAt } = newInviteToken();
    const invite = await this.db.invite.create({
      data: {
        schoolId,
        email: input.email,
        role: input.role,
        tokenHash,
        expiresAt,
        createdById: currentContext()?.userId ?? null,
      },
    });
    await this.audit.record({
      action: 'invite.create',
      entityType: 'Invite',
      entityId: invite.id,
      meta: { role: input.role },
    });
    return { ...pending(invite), url: `${this.webOrigin}/invite/${token}` };
  }

  async revokeInvite(inviteId: string): Promise<void> {
    const result = await this.db.invite.updateMany({
      where: { id: inviteId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count === 0)
      throw new NotFoundException('That invite was already used or cancelled.');
    await this.audit.record({ action: 'invite.revoke', entityType: 'Invite', entityId: inviteId });
  }

  /** Takes someone out of this school and signs them out everywhere. Operators are assigned by the Feewise team. */
  async remove(userId: string): Promise<void> {
    if (userId === currentContext()?.userId)
      throw new BadRequestException(
        'You can’t remove yourself. Ask another proprietor or your Feewise operator.',
      );
    const membership = await this.db.schoolMembership.findFirst({ where: { userId } });
    if (!membership) throw new NotFoundException('That person isn’t a member of this school.');
    if (
      membership.role === 'PROPRIETOR' &&
      (await this.db.schoolMembership.count({ where: { role: 'PROPRIETOR' } })) <= 1
    ) {
      throw new BadRequestException(
        'A school needs at least one proprietor. Invite another proprietor first.',
      );
    }
    await this.db.schoolMembership.delete({ where: { id: membership.id } });
    await this.sessions.revokeAllForUser(userId);
    await this.audit.record({
      action: 'member.remove',
      entityType: 'User',
      entityId: userId,
      meta: { role: membership.role },
    });
  }
}

function pending(invite: {
  id: string;
  email: string;
  role: PendingInvite['role'];
  expiresAt: Date;
}): PendingInvite {
  return {
    id: invite.id,
    email: invite.email,
    role: invite.role,
    expiresAt: invite.expiresAt.toISOString(),
  };
}
