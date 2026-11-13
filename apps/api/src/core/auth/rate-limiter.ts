import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis.module';

export type RateLimit = { limit: number; windowSeconds: number };
export type RateResult = { allowed: boolean; retryAfterSeconds: number };

/** Fixed-window counters in Redis. Keys are hashed by the caller, so emails and IPs aren't stored in the clear. */
@Injectable()
export class RateLimiter {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async hit(key: string, { limit, windowSeconds }: RateLimit): Promise<RateResult> {
    const redisKey = `rate:${key}`;
    const [[, count], [, ttl]] = (await this.redis.multi().incr(redisKey).ttl(redisKey).exec()) as [
      [null, number],
      [null, number],
    ];
    if (ttl < 0) await this.redis.expire(redisKey, windowSeconds);
    return { allowed: count <= limit, retryAfterSeconds: ttl > 0 ? ttl : windowSeconds };
  }

  async reset(key: string): Promise<void> {
    await this.redis.del(`rate:${key}`);
  }
}
