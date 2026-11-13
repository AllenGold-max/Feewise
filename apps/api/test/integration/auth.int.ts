import {
  BadRequestException,
  HttpException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/core/audit/audit.service';
import { hashPassword } from '../../src/core/auth/passwords';
import { RateLimiter } from '../../src/core/auth/rate-limiter';
import { SessionStore } from '../../src/core/auth/session-store';
import type { Env } from '../../src/core/env';
import type { PrismaService } from '../../src/core/prisma.service';
import { redisConnectionOptions } from '../../src/core/redis.module';
import { runWithContext, type Role } from '../../src/core/request-context';
import { createTenantClient } from '../../src/core/tenant/tenant-db';
import { AuthService } from '../../src/modules/auth/auth.service';
import { PeopleService } from '../../src/modules/people/people.service';

const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
// A Redis database of its own, so test sessions and rate limits never mix with development's.
const redis = new Redis({ ...redisConnectionOptions(process.env.REDIS_URL!), db: 15 });
const audit = new AuditService(prisma as unknown as PrismaService);
const sessions = new SessionStore(redis);
const auth = new AuthService(
  prisma as unknown as PrismaService,
  sessions,
  new RateLimiter(redis),
  audit,
);
const people = new PeopleService(
  createTenantClient(prisma),
  prisma as unknown as PrismaService,
  sessions,
  audit,
  { WEB_ORIGINS: 'http://localhost:5173' } as Env,
);

const PASSWORD = 'correct-horse-battery';
let schoolId: string;
let proprietorId: string;

const as = <T>(userId: string, role: Role, fn: () => PromiseLike<T>) =>
  runWithContext(
    { requestId: 'int-test', userId, role, schoolId, platformRole: null },
    async () => await fn(),
  );
const tokenOf = (url: string) => url.split('/invite/')[1]!;

beforeAll(async () => {
  await redis.flushdb();
  await prisma.user.deleteMany({ where: { email: { endsWith: '@int-auth.test' } } });
  await prisma.school.deleteMany({ where: { slug: 'int-auth-school' } });
  schoolId = (
    await prisma.school.create({ data: { name: 'Int Auth School', slug: 'int-auth-school' } })
  ).id;
  const proprietor = await prisma.user.create({
    data: {
      email: 'owner@int-auth.test',
      name: 'Owner',
      passwordHash: await hashPassword(PASSWORD),
    },
  });
  proprietorId = proprietor.id;
  await prisma.schoolMembership.create({
    data: { schoolId, userId: proprietorId, role: 'PROPRIETOR' },
  });
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({
    where: { OR: [{ schoolId }, { actorUserId: proprietorId }] },
  });
  await prisma.school.deleteMany({ where: { slug: 'int-auth-school' } });
  await prisma.user.deleteMany({ where: { email: { endsWith: '@int-auth.test' } } });
  await redis.flushdb();
  await Promise.all([prisma.$disconnect(), redis.quit()]);
});

describe('signing in', () => {
  it('starts a session and says which schools the person can open', async () => {
    const { token, me } = await auth.login(
      { email: 'owner@int-auth.test', password: PASSWORD },
      '10.0.0.1',
    );
    expect(me.schools).toEqual([
      { slug: 'int-auth-school', name: 'Int Auth School', role: 'PROPRIETOR' },
    ]);
    expect(await sessions.touch(token)).toMatchObject({ userId: proprietorId, platformRole: null });
    // Redis holds a hash of the token, never the token itself.
    expect(await redis.keys(`*${token}*`)).toEqual([]);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    await expect(
      auth.login({ email: 'owner@int-auth.test', password: 'wrong-password' }, '10.0.0.2'),
    ).rejects.toThrow(UnauthorizedException);
    await expect(
      auth.login({ email: 'nobody@int-auth.test', password: 'wrong-password' }, '10.0.0.2'),
    ).rejects.toThrow('That email and password don’t match. Check them and try again.');
    const failed = await prisma.auditLog.findMany({
      where: { action: 'auth.login_failed', entityId: proprietorId },
    });
    expect(failed.length).toBeGreaterThan(0);
    expect(JSON.stringify(failed.map((f) => f.meta))).not.toContain('int-auth.test');
  });

  it('slows down guessing: the sixth wrong try for an email is refused', async () => {
    const email = 'owner@int-auth.test';
    await redis.flushdb();
    for (let i = 0; i < 5; i++)
      await expect(auth.login({ email, password: 'guess-guess' }, `10.1.0.${i}`)).rejects.toThrow(
        UnauthorizedException,
      );
    const blocked = auth.login({ email, password: PASSWORD }, '10.1.0.9');
    await expect(blocked).rejects.toThrow(HttpException);
    await expect(blocked).rejects.toMatchObject({ status: 429 });
    await redis.flushdb();
  });

  it('signs out', async () => {
    const { token } = await auth.login(
      { email: 'owner@int-auth.test', password: PASSWORD },
      '10.0.0.3',
    );
    await auth.logout(token, proprietorId);
    expect(await sessions.touch(token)).toBeNull();
  });

  it('changes a password, signing out every other device', async () => {
    const other = (
      await auth.login({ email: 'owner@int-auth.test', password: PASSWORD }, '10.0.0.8')
    ).token;
    await expect(
      auth.changePassword(proprietorId, {
        currentPassword: 'not-it-at-all',
        newPassword: 'a-brand-new-password',
      }),
    ).rejects.toThrow('Your current password isn’t right.');
    const fresh = await auth.changePassword(proprietorId, {
      currentPassword: PASSWORD,
      newPassword: 'a-brand-new-password',
    });
    expect(await sessions.touch(other)).toBeNull();
    expect(await sessions.touch(fresh)).not.toBeNull();
    await expect(
      auth.login({ email: 'owner@int-auth.test', password: PASSWORD }, '10.0.0.8'),
    ).rejects.toThrow(UnauthorizedException);
    // Put it back for the tests below.
    await auth.changePassword(proprietorId, {
      currentPassword: 'a-brand-new-password',
      newPassword: PASSWORD,
    });
  });
});

describe('invites', () => {
  it('lets a new person join with their own name and password, once', async () => {
    const invite = await as(proprietorId, 'PROPRIETOR', () =>
      people.invite({ email: 'bursar@int-auth.test', role: 'BURSAR' }),
    );
    expect(invite.url).toMatch(/^http:\/\/localhost:5173\/invite\/[A-Za-z0-9_-]{43}$/);
    expect(await prisma.invite.count({ where: { tokenHash: tokenOf(invite.url) } })).toBe(0);

    expect(await auth.previewInvite(tokenOf(invite.url), '10.0.0.4')).toEqual({
      schoolName: 'Int Auth School',
      email: 'bursar@int-auth.test',
      role: 'BURSAR',
      hasAccount: false,
    });
    const { me, token } = await auth.acceptInvite(
      tokenOf(invite.url),
      { name: 'New Bursar', password: 'a-long-password' },
      '10.0.0.4',
    );
    expect(me.user.name).toBe('New Bursar');
    expect(me.schools[0]!.role).toBe('BURSAR');
    expect(await sessions.touch(token)).not.toBeNull();

    await expect(
      auth.acceptInvite(
        tokenOf(invite.url),
        { name: 'Again', password: 'a-long-password' },
        '10.0.0.4',
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('refuses expired and replaced links', async () => {
    const first = await as(proprietorId, 'PROPRIETOR', () =>
      people.invite({ email: 'late@int-auth.test', role: 'BURSAR' }),
    );
    const second = await as(proprietorId, 'PROPRIETOR', () =>
      people.invite({ email: 'late@int-auth.test', role: 'BURSAR' }),
    );
    await expect(auth.previewInvite(tokenOf(first.url), '10.0.0.5')).rejects.toThrow(
      NotFoundException,
    );

    await prisma.invite.update({
      where: { id: second.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(auth.previewInvite(tokenOf(second.url), '10.0.0.5')).rejects.toThrow(
      'This invite link has expired or was already used. Ask for a new one.',
    );
  });

  it('asks someone who already has an account for that account’s password', async () => {
    const other = await prisma.school.create({
      data: { name: 'Int Auth Other', slug: 'int-auth-other' },
    });
    try {
      const invite = await runWithContext(
        {
          requestId: 'int',
          userId: proprietorId,
          role: 'PROPRIETOR',
          schoolId: other.id,
          platformRole: null,
        },
        () => people.invite({ email: 'owner@int-auth.test', role: 'BURSAR' }),
      );
      expect((await auth.previewInvite(tokenOf(invite.url), '10.0.0.6')).hasAccount).toBe(true);
      await expect(
        auth.acceptInvite(
          tokenOf(invite.url),
          { name: 'Owner', password: 'not-my-password' },
          '10.0.0.6',
        ),
      ).rejects.toThrow(UnauthorizedException);
      const { me } = await auth.acceptInvite(
        tokenOf(invite.url),
        { name: 'Ignored', password: PASSWORD },
        '10.0.0.6',
      );
      expect(me.user.name).toBe('Owner');
      expect(me.schools.map((s) => s.slug).sort()).toEqual(['int-auth-other', 'int-auth-school']);
    } finally {
      await prisma.school.delete({ where: { id: other.id } });
    }
  });
});

describe('managing people', () => {
  it('removes a member and signs them out everywhere', async () => {
    const bursar = await prisma.user.findUniqueOrThrow({
      where: { email: 'bursar@int-auth.test' },
    });
    const { token } = await auth.login(
      { email: 'bursar@int-auth.test', password: 'a-long-password' },
      '10.0.0.7',
    );
    const list = await as(proprietorId, 'PROPRIETOR', () => people.list());
    expect(list.members.map((m) => [m.name, m.role, m.isYou])).toEqual([
      ['Owner', 'PROPRIETOR', true],
      ['New Bursar', 'BURSAR', false],
    ]);

    await as(proprietorId, 'PROPRIETOR', () => people.remove(bursar.id));
    expect(await sessions.touch(token)).toBeNull();
    expect((await auth.me(bursar.id)).schools).toEqual([]);
  });

  it('keeps at least one proprietor, and nobody removes themselves', async () => {
    await expect(as(proprietorId, 'PROPRIETOR', () => people.remove(proprietorId))).rejects.toThrow(
      'You can’t remove yourself.',
    );
    // An operator can't remove the only proprietor either.
    const operatorId = '00000000-0000-4000-8000-000000000001';
    await expect(as(operatorId, 'OPERATOR', () => people.remove(proprietorId))).rejects.toThrow(
      BadRequestException,
    );

    const second = await prisma.user.create({
      data: { email: 'second@int-auth.test', name: 'Second', passwordHash: null },
    });
    await prisma.schoolMembership.create({
      data: { schoolId, userId: second.id, role: 'PROPRIETOR' },
    });
    await expect(
      as(operatorId, 'OPERATOR', () => people.remove(second.id)),
    ).resolves.toBeUndefined();
  });
});
