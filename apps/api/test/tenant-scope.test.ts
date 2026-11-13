import { describe, expect, it } from 'vitest';
import { scopeQuery, TenantViolation } from '../src/core/tenant/tenant-scope';

const SCHOOL = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';
const TENANT_MODELS = new Set(['Student', 'Transaction', 'Allocation']);

const scope = (model: string, operation: string, args?: Record<string, unknown>) =>
  scopeQuery({ model, operation, args, schoolId: SCHOOL, tenantModels: TENANT_MODELS });

describe('reads, updates and deletes on school-owned tables', () => {
  it.each([
    'findMany',
    'findFirst',
    'findFirstOrThrow',
    'count',
    'aggregate',
    'groupBy',
    'updateMany',
    'deleteMany',
  ])('%s gets a schoolId filter even with no args', (operation) => {
    expect(scope('Student', operation)).toEqual({ where: { schoolId: SCHOOL } });
  });

  it('keeps the caller’s filters and adds the school', () => {
    expect(scope('Student', 'findMany', { where: { lastName: 'Adebayo' }, take: 20 })).toEqual({
      where: { lastName: 'Adebayo', schoolId: SCHOOL },
      take: 20,
    });
  });

  it.each(['findUnique', 'findUniqueOrThrow', 'update', 'delete'])(
    '%s keeps the unique key at the top level and adds the school beside it',
    (operation) => {
      expect(scope('Student', operation, { where: { id: 'abc' } })).toEqual({
        where: { id: 'abc', schoolId: SCHOOL },
      });
    },
  );

  it('accepts a schoolId filter that matches the current school', () => {
    expect(scope('Student', 'findMany', { where: { schoolId: SCHOOL } })).toEqual({
      where: { schoolId: SCHOOL },
    });
  });

  it('refuses a schoolId filter for a different school', () => {
    expect(() => scope('Student', 'findMany', { where: { schoolId: OTHER } })).toThrow(
      TenantViolation,
    );
    expect(() =>
      scope('Student', 'findMany', { where: { schoolId: { in: [SCHOOL, OTHER] } } }),
    ).toThrow(TenantViolation);
  });

  it('does not mutate the caller’s args', () => {
    const args = { where: { lastName: 'Adebayo' } };
    scope('Student', 'findMany', args);
    expect(args).toEqual({ where: { lastName: 'Adebayo' } });
  });
});

describe('creates on school-owned tables', () => {
  it('stamps schoolId on create', () => {
    expect(scope('Student', 'create', { data: { firstName: 'Tobi' } })).toEqual({
      data: { firstName: 'Tobi', schoolId: SCHOOL },
    });
  });

  it('stamps schoolId on every row of createMany / createManyAndReturn', () => {
    expect(
      scope('Student', 'createMany', { data: [{ firstName: 'Tobi' }, { firstName: 'Ada' }] }),
    ).toEqual({
      data: [
        { firstName: 'Tobi', schoolId: SCHOOL },
        { firstName: 'Ada', schoolId: SCHOOL },
      ],
    });
    expect(scope('Student', 'createManyAndReturn', { data: { firstName: 'Tobi' } })).toEqual({
      data: { firstName: 'Tobi', schoolId: SCHOOL },
    });
  });

  it('refuses rows aimed at another school, or set through the `school` relation', () => {
    expect(() => scope('Student', 'create', { data: { schoolId: OTHER } })).toThrow(
      TenantViolation,
    );
    expect(() => scope('Student', 'createMany', { data: [{}, { schoolId: OTHER }] })).toThrow(
      TenantViolation,
    );
    expect(() =>
      scope('Student', 'create', { data: { school: { connect: { id: OTHER } } } }),
    ).toThrow(TenantViolation);
  });

  it('scopes upsert: filtered lookup, stamped create', () => {
    expect(
      scope('Student', 'upsert', {
        where: { id: 'abc' },
        create: { firstName: 'Tobi' },
        update: { firstName: 'Tobi' },
      }),
    ).toEqual({
      where: { id: 'abc', schoolId: SCHOOL },
      create: { firstName: 'Tobi', schoolId: SCHOOL },
      update: { firstName: 'Tobi' },
    });
  });
});

describe('moving rows between schools', () => {
  it('refuses updates that change schoolId', () => {
    expect(() =>
      scope('Student', 'update', { where: { id: 'abc' }, data: { schoolId: OTHER } }),
    ).toThrow(TenantViolation);
    expect(() =>
      scope('Student', 'updateMany', { data: { school: { connect: { id: OTHER } } } }),
    ).toThrow(TenantViolation);
    expect(() =>
      scope('Student', 'upsert', { where: { id: 'a' }, create: {}, update: { schoolId: OTHER } }),
    ).toThrow(TenantViolation);
  });
});

describe('the School table itself', () => {
  it.each(['findUnique', 'findUniqueOrThrow', 'findFirst', 'findMany', 'count', 'update'])(
    '%s is limited to the current school by id',
    (operation) => {
      expect(scope('School', operation, { where: {} })).toEqual({ where: { id: SCHOOL } });
    },
  );

  it.each(['create', 'createMany', 'delete', 'deleteMany', 'upsert', 'updateMany'])(
    '%s is refused',
    (operation) => {
      expect(() => scope('School', operation, { data: {} })).toThrow(TenantViolation);
    },
  );
});

describe('fails closed', () => {
  it('refuses tables that are not school-owned (User, AuditLog)', () => {
    expect(() => scope('User', 'findMany')).toThrow(TenantViolation);
    expect(() => scope('AuditLog', 'create', { data: {} })).toThrow(TenantViolation);
  });

  it('refuses operations it does not know', () => {
    expect(() => scope('Student', 'findRaw')).toThrow(TenantViolation);
    expect(() => scope('Student', 'somethingNew')).toThrow(TenantViolation);
  });

  it('refuses to run without a school', () => {
    expect(() =>
      scopeQuery({
        model: 'Student',
        operation: 'findMany',
        args: {},
        schoolId: '',
        tenantModels: TENANT_MODELS,
      }),
    ).toThrow(TenantViolation);
  });
});
