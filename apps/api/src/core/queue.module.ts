import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { ENV, type Env } from './env';
import { redisConnectionOptions } from './redis.module';

/** BullMQ's Redis connection, shared by queue producers (API) and processors (worker). */
@Global()
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env) => ({ connection: redisConnectionOptions(env.REDIS_URL) }),
    }),
  ],
  exports: [BullModule],
})
export class QueueModule {}
