import type { OperatorAccess } from '@feewise/shared';

type Assignment = { status: 'PENDING' | 'ACTIVE' | 'DECLINED' | 'REMOVED'; expiresAt: Date | null };

/** What an operator's assignment means right now. Approved access past its end date has expired. */
export function operatorAccess(assignment: Assignment, now: Date = new Date()): OperatorAccess {
  if (assignment.status !== 'ACTIVE') return { status: assignment.status, until: null };
  const until = assignment.expiresAt?.toISOString() ?? null;
  return assignment.expiresAt && assignment.expiresAt > now
    ? { status: 'ACTIVE', until }
    : { status: 'EXPIRED', until };
}

export const daysFrom = (now: Date, days: number) =>
  new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

/** What an operator is told when they open a school they can't use right now. */
export const NO_ACCESS_MESSAGE: Record<Exclude<OperatorAccess['status'], 'ACTIVE'>, string> = {
  PENDING: 'The proprietor hasn’t approved your access to this school yet.',
  EXPIRED: 'Your access to this school has ended. Ask the proprietor again from your school list.',
  DECLINED:
    'The proprietor declined your access to this school. Ask again from your school list if you still need it.',
  REMOVED:
    'The proprietor removed your access to this school. Ask again from your school list if you still need it.',
};
