/** Thrown whenever a query could reach outside the current school. Always a bug, never user error. */
export class TenantViolation extends Error {
  override name = 'TenantViolation';
}

type Args = Record<string, unknown>;

export type ScopeInput = {
  model: string;
  operation: string;
  args: Args | undefined;
  schoolId: string;
  tenantModels: ReadonlySet<string>;
};

const WHERE_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
]);
const CREATE_OPERATIONS = new Set(['create', 'createMany', 'createManyAndReturn']);
// A school may read and update its own row (settings), never create or delete schools.
const SCHOOL_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'update',
]);

/**
 * Rewrites a Prisma query so it can only touch the given school's rows. Pure, so every rule is unit-tested.
 * Unknown models and operations are refused rather than passed through.
 */
export function scopeQuery({ model, operation, args, schoolId, tenantModels }: ScopeInput): Args {
  if (!schoolId) throw new TenantViolation('No school in the current request context');
  const scoped: Args = { ...(args ?? {}) };

  if (model === 'School') {
    if (!SCHOOL_OPERATIONS.has(operation)) {
      throw new TenantViolation(
        `School.${operation} is not allowed through the school-scoped client`,
      );
    }
    scoped.where = withFilter(scoped.where, 'id', schoolId);
    return scoped;
  }

  if (!tenantModels.has(model)) {
    throw new TenantViolation(`${model} is not school-owned; use the platform client`);
  }

  if (WHERE_OPERATIONS.has(operation)) {
    scoped.where = withFilter(scoped.where, 'schoolId', schoolId);
    if (operation.startsWith('update')) assertStaysInSchool(scoped.data, schoolId);
    return scoped;
  }

  if (CREATE_OPERATIONS.has(operation)) {
    scoped.data = Array.isArray(scoped.data)
      ? scoped.data.map((row) => stampSchool(row, schoolId))
      : stampSchool(scoped.data, schoolId);
    return scoped;
  }

  if (operation === 'upsert') {
    scoped.where = withFilter(scoped.where, 'schoolId', schoolId);
    scoped.create = stampSchool(scoped.create, schoolId);
    assertStaysInSchool(scoped.update, schoolId);
    return scoped;
  }

  throw new TenantViolation(`${model}.${operation} is not supported by the school-scoped client`);
}

function withFilter(where: unknown, key: string, value: string): Args {
  const filter = isRecord(where) ? where : {};
  if (key in filter && filter[key] !== value)
    throw new TenantViolation('Query targets a different school');
  return { ...filter, [key]: value };
}

function stampSchool(row: unknown, schoolId: string): Args {
  const data = isRecord(row) ? row : {};
  assertStaysInSchool(data, schoolId);
  return { ...data, schoolId };
}

function assertStaysInSchool(data: unknown, schoolId: string): void {
  if (!isRecord(data)) return;
  if ('school' in data)
    throw new TenantViolation('Set schoolId directly; the school relation is not allowed here');
  if ('schoolId' in data && data.schoolId !== schoolId)
    throw new TenantViolation('Rows cannot move between schools');
}

function isRecord(value: unknown): value is Args {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
