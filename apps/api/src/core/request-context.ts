import { AsyncLocalStorage } from 'node:async_hooks';
import { TenantViolation } from './tenant/tenant-scope';

export type Role = 'OPERATOR' | 'PROPRIETOR' | 'BURSAR';

export type RequestContext = {
  requestId: string;
  userId: string | null;
  /** The caller's role in the school in the URL, set by SchoolAccessGuard. */
  role: Role | null;
  /** Set by SchoolAccessGuard once the school in the URL has been resolved and access checked. */
  schoolId: string | null;
  /** From the session: operators work across the schools they're assigned to. */
  platformRole: 'OPERATOR' | null;
};

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithContext<T>(context: RequestContext, fn: () => T): T {
  return storage.run(context, fn);
}

export function currentContext(): RequestContext | undefined {
  return storage.getStore();
}

export function requireSchoolId(): string {
  const schoolId = storage.getStore()?.schoolId;
  if (!schoolId) throw new TenantViolation('No school in the current request context');
  return schoolId;
}
