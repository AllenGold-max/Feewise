import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  AcceptInvite,
  ChangePassword,
  InvitePreview,
  LoginInput,
  Me,
  MeSchool,
} from '@feewise/shared';
import { AuditService } from '../../core/audit/audit.service';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../../core/auth/passwords';
import { RateLimiter, type RateLimit } from '../../core/auth/rate-limiter';
import { hashToken, SessionStore } from '../../core/auth/session-store';
import { PrismaService } from '../../core/prisma.service';
import { operatorAccess } from '../../core/tenant/operator-access';

// Accounts live outside any one school, so this module uses the platform client (CLAUDE.md allows it for auth).

const LOGIN_PER_EMAIL: RateLimit = { limit: 5, windowSeconds: 15 * 60 };
const LOGIN_PER_IP: RateLimit = { limit: 30, windowSeconds: 15 * 60 };
const INVITE_PER_IP: RateLimit = { limit: 30, windowSeconds: 15 * 60 };

/** Rate-limit keys are hashed, so Redis never holds emails or IP addresses. */
const limitKey = (kind: string, value: string) =>
  `${kind}:${createHash('sha256').update(value).digest('hex').slice(0, 32)}`;

class TooManyAttempts extends HttpException {
  constructor(retryAfterSeconds: number) {
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    super(
      `Too many attempts. Please wait ${minutes} minute${minutes === 1 ? '' : 's'} and try again.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

export type SignedIn = { token: string; me: Me };

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionStore,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
  ) {}

  async login(input: LoginInput, ip: string): Promise<SignedIn> {
    for (const [key, limit] of [
      [limitKey('login-ip', ip), LOGIN_PER_IP],
      [limitKey('login-email', input.email), LOGIN_PER_EMAIL],
    ] as const) {
      const result = await this.limiter.hit(key, limit);
      if (!result.allowed) {
        await this.audit.record({
          action: 'auth.login_throttled',
          entityType: 'User',
          schoolId: null,
          actorUserId: null,
        });
        throw new TooManyAttempts(result.retryAfterSeconds);
      }
    }

    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    let ok = false;
    if (user?.passwordHash && !user.disabledAt)
      ok = await verifyPassword(user.passwordHash, input.password);
    else await burnPasswordCheck(input.password);
    if (!user || !ok) {
      await this.audit.record({
        action: 'auth.login_failed',
        entityType: 'User',
        entityId: user?.id ?? null,
        schoolId: null,
        actorUserId: null,
      });
      throw new UnauthorizedException(
        'That email and password don’t match. Check them and try again.',
      );
    }

    await this.limiter.reset(limitKey('login-email', input.email));
    const token = await this.sessions.create(user.id, user.platformRole);
    await this.audit.record({
      action: 'auth.login',
      entityType: 'User',
      entityId: user.id,
      schoolId: null,
      actorUserId: user.id,
    });
    return { token, me: await this.me(user.id) };
  }

  async logout(token: string | null, userId: string | null): Promise<void> {
    if (token) await this.sessions.revoke(token);
    if (userId)
      await this.audit.record({
        action: 'auth.logout',
        entityType: 'User',
        entityId: userId,
        schoolId: null,
        actorUserId: userId,
      });
  }

  async me(userId: string): Promise<Me> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        memberships: { include: { school: { select: { slug: true, name: true } } } },
        operatorAssignments: { include: { school: { select: { slug: true, name: true } } } },
      },
    });
    if (!user || user.disabledAt) throw new UnauthorizedException('Please sign in.');
    const schools: MeSchool[] =
      user.platformRole === 'OPERATOR'
        ? user.operatorAssignments.map((a) => ({
            ...a.school,
            role: 'OPERATOR' as const,
            access: operatorAccess(a),
          }))
        : user.memberships.map((m) => ({ ...m.school, role: m.role }));
    return {
      user: { id: user.id, name: user.name, email: user.email },
      platformRole: user.platformRole,
      schools: schools.sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  /** Signs out every other session, and returns a fresh one for this device. */
  async changePassword(userId: string, input: ChangePassword): Promise<string> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.passwordHash || user.disabledAt) throw new UnauthorizedException('Please sign in.');
    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw new BadRequestException('Your current password isn’t right.');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(input.newPassword) },
    });
    await this.sessions.revokeAllForUser(userId);
    await this.audit.record({
      action: 'auth.password_change',
      entityType: 'User',
      entityId: userId,
      schoolId: null,
      actorUserId: userId,
    });
    return this.sessions.create(userId, user.platformRole);
  }

  async previewInvite(token: string, ip: string): Promise<InvitePreview> {
    await this.throttleInvites(ip);
    const invite = await this.openInvite(token);
    const user = await this.prisma.user.findUnique({
      where: { email: invite.email },
      select: { passwordHash: true },
    });
    return {
      schoolName: invite.school.name,
      email: invite.email,
      role: invite.role,
      hasAccount: Boolean(user?.passwordHash),
    };
  }

  /** Joins the school. A new person sets their name and password; someone with an account proves it with theirs. */
  async acceptInvite(token: string, input: AcceptInvite, ip: string): Promise<SignedIn> {
    await this.throttleInvites(ip);
    const invite = await this.openInvite(token);
    const existing = await this.prisma.user.findUnique({ where: { email: invite.email } });
    if (existing?.platformRole === 'OPERATOR' || existing?.disabledAt)
      throw new ForbiddenException('This account can’t join a school through an invite.');
    if (existing?.passwordHash && !(await verifyPassword(existing.passwordHash, input.password))) {
      throw new UnauthorizedException(
        'You already have a Feewise account. Enter its password to join this school.',
      );
    }
    if (!existing && !input.name) throw new BadRequestException('Enter your name.');
    const name = input.name ?? existing?.name ?? '';
    const passwordHash = existing?.passwordHash ?? (await hashPassword(input.password));

    const userId = await this.prisma.$transaction(async (tx) => {
      // Claim the invite first, so the same link can't be used twice at once.
      const claimed = await tx.invite.updateMany({
        where: { id: invite.id, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: new Date() },
      });
      if (claimed.count !== 1)
        throw new NotFoundException(
          'This invite link has expired or was already used. Ask for a new one.',
        );
      const user = existing
        ? await tx.user.update({ where: { id: existing.id }, data: { passwordHash } })
        : await tx.user.create({ data: { email: invite.email, name, passwordHash } });
      await tx.schoolMembership.upsert({
        where: { schoolId_userId: { schoolId: invite.schoolId, userId: user.id } },
        update: { role: invite.role },
        create: { schoolId: invite.schoolId, userId: user.id, role: invite.role },
      });
      return user.id;
    });

    await this.audit.record({
      action: 'invite.accept',
      entityType: 'Invite',
      entityId: invite.id,
      schoolId: invite.schoolId,
      actorUserId: userId,
      meta: { role: invite.role },
    });
    const sessionToken = await this.sessions.create(userId, null);
    await this.audit.record({
      action: 'auth.login',
      entityType: 'User',
      entityId: userId,
      schoolId: null,
      actorUserId: userId,
    });
    return { token: sessionToken, me: await this.me(userId) };
  }

  private async openInvite(token: string) {
    const invite = await this.prisma.invite.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { school: { select: { name: true } } },
    });
    if (
      !invite ||
      invite.acceptedAt ||
      invite.revokedAt ||
      invite.expiresAt.getTime() < Date.now()
    ) {
      throw new NotFoundException(
        'This invite link has expired or was already used. Ask for a new one.',
      );
    }
    return invite;
  }

  private async throttleInvites(ip: string): Promise<void> {
    const result = await this.limiter.hit(limitKey('invite-ip', ip), INVITE_PER_IP);
    if (!result.allowed) throw new TooManyAttempts(result.retryAfterSeconds);
  }
}
