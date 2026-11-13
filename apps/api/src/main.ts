import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { ENV, type Env } from './core/env';
import { securityMiddleware } from './core/auth/http-security';
import { SafeErrorsFilter } from './core/errors.filter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const env = app.get<Env>(ENV);
  app.use(
    securityMiddleware(
      env.WEB_ORIGINS.split(',').map((o) => o.trim()),
      env.NODE_ENV === 'production',
    ),
  );
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new SafeErrorsFilter());
  app.enableShutdownHooks();

  await app.listen(env.API_PORT, '0.0.0.0');
}

void bootstrap();
