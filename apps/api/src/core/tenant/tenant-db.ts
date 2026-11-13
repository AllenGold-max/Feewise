import { AsyncLocalStorage } from 'node:async_hooks';
import { Global, Inject, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { ENV, type Env } from '../env';
import { requireSchoolId } from '../request-context';
import { scopeQuery } from './tenant-scope';

// Every model with a schoolId column, except the audit log, which is written only through audit.record().
export const TENANT_MODELS: ReadonlySet<string> = new Set(
  Prisma.dmmf.datamodel.models
    .filter((m) => m.name !== 'AuditLog' && m.fields.some((f) => f.name === 'schoolId'))
    .map((m) => m.name),
);

// Set while a tenantTransaction() callback runs: its connection already carries app.school_id.
const inSchoolTransaction = new AsyncLocalStorage<string>();

const setSchool = (prisma: PrismaClient, schoolId: string) =>
  prisma.$executeRaw`SELECT set_config('app.school_id', ${schoolId}, true)`;

/**
 * A Prisma client that only ever sees the current request's school. Feature code uses this, never PrismaService.
 * Two layers: every query is rewritten to the school (scopeQuery), and each runs in a transaction that sets
 * `app.school_id`, so Postgres row-level security refuses anything else when connected as `feewise_app`.
 * - Creates pass `schoolId: requireSchoolId()` (Prisma's types still require it); a mismatch is refused.
 * - Use unchecked inputs (`familyId: x`, not `family: { connect }`) and no nested writes.
 * - Await queries inside the request: Prisma queries are lazy, and one awaited later fails closed.
 * - Interactive transactions go through tenantTransaction(), never `db.$transaction(async ...)` directly.
 */
export function createTenantClient(
  prisma: PrismaClient,
  getSchoolId: () => string = requireSchoolId,
) {
  return prisma.$extends({
    name: 'tenant-scope',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const schoolId = getSchoolId();
          const scoped = scopeQuery({
            model,
            operation,
            args: args as Record<string, unknown> | undefined,
            schoolId,
            tenantModels: TENANT_MODELS,
          }) as typeof args;
          const txSchool = inSchoolTransaction.getStore();
          if (txSchool !== undefined) {
            if (txSchool !== schoolId) throw new Error('Transaction belongs to a different school');
            return query(scoped);
          }
          const [, result] = await prisma.$transaction([
            setSchool(prisma, schoolId),
            query(scoped),
          ]);
          return result;
        },
      },
    },
  });
}

export type TenantDb = ReturnType<typeof createTenantClient>;
export type TenantTx = Parameters<Parameters<TenantDb['$transaction']>[0]>[0];
export const TENANT_DB = Symbol('TENANT_DB');

/** An interactive transaction in the current school: sets app.school_id first, then runs `fn` on the transaction. */
export function tenantTransaction<T>(
  db: TenantDb,
  fn: (tx: TenantTx) => Promise<T>,
  options?: { timeout?: number; maxWait?: number },
): Promise<T> {
  const schoolId = requireSchoolId();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.school_id', ${schoolId}, true)`;
    return inSchoolTransaction.run(schoolId, () => fn(tx));
  }, options);
}

/** Connects as the restricted `feewise_app` role, so row-level security applies to everything it does. */
@Injectable()
export class AppPrismaClient extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(ENV) env: Env) {
    super({ datasourceUrl: env.DATABASE_URL_APP, errorFormat: 'minimal' });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

@Global()
@Module({
  providers: [
    AppPrismaClient,
    {
      provide: TENANT_DB,
      inject: [AppPrismaClient],
      useFactory: (prisma: AppPrismaClient) => createTenantClient(prisma),
    },
  ],
  exports: [TENANT_DB],
})
export class TenantDbModule {}
