import { Global, Module } from '@nestjs/common';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  API_PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().url(),
  /** The restricted `feewise_app` role (prisma/roles.sql): the school-scoped client connects with it, so row-level security applies. */
  DATABASE_URL_APP: z.string().url(),
  /** Origins allowed to send writes with cookies (the web app). Comma-separated. */
  WEB_ORIGINS: z.string().default('http://localhost:5173'),
  REDIS_URL: z.string().url(),
  FIELD_ENCRYPTION_KEY: z.string().min(1),
  PHONE_HASH_KEY: z.string().min(1),
  FILE_MASTER_KEY: z.string().min(1),
  /** Encrypted uploads (development backend). Relative paths resolve from the API's working directory. */
  FILE_STORAGE_DIR: z.string().min(1),
});

export type Env = z.infer<typeof envSchema>;

export const ENV = Symbol('ENV');

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    // Name the bad keys only: values may be secrets.
    const keys = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(`Invalid or missing environment variables: ${keys}`);
  }
  return parsed.data;
}

@Global()
@Module({
  providers: [{ provide: ENV, useFactory: () => loadEnv() }],
  exports: [ENV],
})
export class EnvModule {}
