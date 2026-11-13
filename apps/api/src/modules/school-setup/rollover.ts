import { toKobo, type Kobo } from '@feewise/shared';

// Starting the next term (PLAN.md §11 Phase 9): which term comes next, where each class moves, and what every
// student carries forward. Pure, so the rules are unit-tested; the service reads and writes the rows.

type TermName = 'FIRST' | 'SECOND' | 'THIRD';
export type Promotion = { fromClassId: string; toClassId: string | null };

export type RolloverEnrolment = {
  enrolmentId: string;
  studentId: string;
  classId: string;
  status: 'ACTIVE' | 'WITHDRAWN' | 'GRADUATED';
  /** Expected minus paid this term: positive still owed, negative in credit. */
  balanceKobo: Kobo;
};

export type RolloverPlan = {
  moves: Array<{
    studentId: string;
    fromEnrolmentId: string;
    toClassId: string;
    openingBalanceKobo: Kobo;
  }>;
  /** The top class at a new session: they leave the school; what they owe stays on this term. */
  leaving: Array<{ studentId: string; balanceKobo: Kobo }>;
  arrearsKobo: Kobo;
  creditKobo: Kobo;
  /** Students already marked as having left. */
  notContinuing: number;
};

export function nextTermOf(term: { name: TermName; session: string }): {
  name: TermName;
  session: string;
  newSession: boolean;
} {
  if (term.name === 'FIRST') return { name: 'SECOND', session: term.session, newSession: false };
  if (term.name === 'SECOND') return { name: 'THIRD', session: term.session, newSession: false };
  const [start, end] = term.session.split('/').map(Number) as [number, number];
  return { name: 'FIRST', session: `${start + 1}/${end + 1}`, newSession: true };
}

/** Each class moves up one in the school's order; the last class leaves. */
export function defaultPromotions(classes: Array<{ id: string; sortOrder: number }>): Promotion[] {
  const ordered = [...classes].sort((a, b) => a.sortOrder - b.sortOrder);
  return ordered.map((c, i) => ({ fromClassId: c.id, toClassId: ordered[i + 1]?.id ?? null }));
}

export function planRollover(input: {
  enrolments: RolloverEnrolment[];
  newSession: boolean;
  promotions: Promotion[];
}): RolloverPlan {
  const target = new Map(input.promotions.map((p) => [p.fromClassId, p.toClassId]));
  const continuing = input.enrolments.filter((e) => e.status === 'ACTIVE');
  if (input.newSession) {
    const undecided = [...new Set(continuing.map((e) => e.classId))].filter(
      (id) => !target.has(id),
    );
    if (undecided.length > 0) throw new RangeError('Choose where every class goes next session');
  }

  const moves: RolloverPlan['moves'] = [];
  const leaving: RolloverPlan['leaving'] = [];
  for (const e of continuing) {
    const toClassId = input.newSession ? target.get(e.classId)! : e.classId;
    if (toClassId === null) leaving.push({ studentId: e.studentId, balanceKobo: e.balanceKobo });
    else
      moves.push({
        studentId: e.studentId,
        fromEnrolmentId: e.enrolmentId,
        toClassId,
        openingBalanceKobo: e.balanceKobo,
      });
  }
  const sum = (values: number[]) => toKobo(values.reduce((n, v) => n + v, 0));
  return {
    moves,
    leaving,
    arrearsKobo: sum(moves.map((m) => Math.max(0, m.openingBalanceKobo))),
    creditKobo: sum(moves.map((m) => Math.max(0, -m.openingBalanceKobo))),
    notContinuing: input.enrolments.length - continuing.length,
  };
}
