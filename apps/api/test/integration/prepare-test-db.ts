import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

/**
 * Vitest global setup for integration tests: applies migrations to DATABASE_URL_TEST.
 * Uses a dedicated local database instead of Testcontainers because this dev machine has no Docker (PLAN.md §1).
 */
export default function setup(): void {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) throw new Error('DATABASE_URL_TEST is not set (see .env.example)');
  if (!new URL(url).pathname.endsWith('_test'))
    throw new Error('DATABASE_URL_TEST must point at a *_test database');

  const prismaCli = resolve(__dirname, '../../node_modules/prisma/build/index.js');
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: resolve(__dirname, '../..'),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
