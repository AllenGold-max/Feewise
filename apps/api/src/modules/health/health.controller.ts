import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { PrismaService } from '../../core/prisma.service';
import { REDIS } from '../../core/redis.module';

type Dependency = 'up' | 'down';

export type HealthResponse = { status: 'ok' | 'degraded'; database: Dependency; redis: Dependency };

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get()
  async check(): Promise<HealthResponse> {
    const [database, redis] = await Promise.all([
      this.prisma.$queryRaw`SELECT 1`.then(
        (): Dependency => 'up',
        (): Dependency => 'down',
      ),
      this.redis.ping().then(
        (): Dependency => 'up',
        (): Dependency => 'down',
      ),
    ]);

    const body: HealthResponse = {
      status: database === 'up' && redis === 'up' ? 'ok' : 'degraded',
      database,
      redis,
    };
    if (body.status !== 'ok') throw new ServiceUnavailableException(body);
    return body;
  }
}
