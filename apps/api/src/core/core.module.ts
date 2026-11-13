import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { AuditModule } from './audit/audit.service';
import { AuthCoreModule } from './auth/auth-core.module';
import { ENV, EnvModule, type Env } from './env';
import { FilesModule } from './files/file-store';
import { loggerParams } from './logger.config';
import { PrismaModule } from './prisma.service';
import { RedisModule } from './redis.module';
import { SchoolAccessGuard } from './tenant/school-access.guard';
import { TenantDbModule } from './tenant/tenant-db';

/** Infrastructure shared by the HTTP app and the worker. */
@Module({
  imports: [
    EnvModule,
    LoggerModule.forRootAsync({
      imports: [EnvModule],
      inject: [ENV],
      useFactory: (env: Env) => loggerParams(env),
    }),
    PrismaModule,
    RedisModule,
    TenantDbModule,
    AuditModule,
    AuthCoreModule,
    FilesModule,
  ],
  providers: [SchoolAccessGuard],
  exports: [SchoolAccessGuard],
})
export class CoreModule {}
