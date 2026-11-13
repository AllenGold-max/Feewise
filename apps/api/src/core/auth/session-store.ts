import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis.module';

// Opaque session tokens in an httpOnly cookie, backed by Redis (PLAN.md §9). Redis holds only a hash of each token,
// so a copy of Redis can't be replayed as cookies.

export const IDLE_TIMEOUT_SECONDS = 12 * 60 * 60;
export const ABSOLUTE_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000;

export type Session = { userId: string; platformRole: 'OPERATOR' | null; createdAt: number };

const key = (tokenHash: string) => `session:${tokenHash}`;
const userKey = (userId: string) => `user-sessions:${userId}`;
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class SessionStore {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async create(
    userId: string,
    platformRole: Session['platformRole'],
    now = Date.now(),
  ): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const session: Session = { userId, platformRole, createdAt: now };
    await this.redis
      .multi()
      .set(key(tokenHash), JSON.stringify(session), 'EX', IDLE_TIMEOUT_SECONDS)
      .sadd(userKey(userId), tokenHash)
      .expire(userKey(userId), Math.ceil(ABSOLUTE_TIMEOUT_MS / 1000))
      .exec();
    return token;
  }

  /** The session for a cookie, sliding its idle timeout. Null when missing, expired or past its absolute age. */
  async touch(token: string, now = Date.now()): Promise<Session | null> {
    const tokenHash = hashToken(token);
    const raw = await this.redis.get(key(tokenHash));
    if (!raw) return null;
    const session = parseSession(raw);
    if (!session || now - session.createdAt > ABSOLUTE_TIMEOUT_MS) {
      await this.redis.del(key(tokenHash));
      return null;
    }
    await this.redis.expire(key(tokenHash), IDLE_TIMEOUT_SECONDS);
    return session;
  }

  async revoke(token: string): Promise<void> {
    const tokenHash = hashToken(token);
    const raw = await this.redis.get(key(tokenHash));
    const session = raw ? parseSession(raw) : null;
    await this.redis.del(key(tokenHash));
    if (session) await this.redis.srem(userKey(session.userId), tokenHash);
  }

  /** Signs someone out everywhere: after removal from a school, a role change, or "delete everything". */
  async revokeAllForUser(userId: string): Promise<number> {
    const hashes = await this.redis.smembers(userKey(userId));
    if (hashes.length > 0) await this.redis.del(...hashes.map(key));
    await this.redis.del(userKey(userId));
    return hashes.length;
  }
}

function parseSession(raw: string): Session | null {
  try {
    const value = JSON.parse(raw) as Partial<Session>;
    if (typeof value.userId !== 'string' || typeof value.createdAt !== 'number') return null;
    return {
      userId: value.userId,
      platformRole: value.platformRole === 'OPERATOR' ? 'OPERATOR' : null,
      createdAt: value.createdAt,
    };
  } catch {
    return null;
  }
}
