import { toKobo } from '@feewise/shared';
import { describe, expect, it } from 'vitest';
import {
  defaultPromotions,
  nextTermOf,
  planRollover,
  type RolloverEnrolment,
} from '../../src/modules/school-setup/rollover';

const CLASSES = [
  { id: 'p5', sortOrder: 5 },
  { id: 'p6', sortOrder: 6 },
  { id: 'j1', sortOrder: 7 },
  { id: 's3', sortOrder: 12 },
];

const enrolment = (
  o: Partial<RolloverEnrolment> & { studentId: string; classId: string },
): RolloverEnrolment => ({
  enrolmentId: `e-${o.studentId}`,
  status: 'ACTIVE',
  balanceKobo: toKobo(0),
  ...o,
});

describe('nextTermOf', () => {
  it('moves through the year, then into the next session', () => {
    expect(nextTermOf({ name: 'FIRST', session: '2026/2027' })).toEqual({
      name: 'SECOND',
      session: '2026/2027',
      newSession: false,
    });
    expect(nextTermOf({ name: 'SECOND', session: '2026/2027' })).toEqual({
      name: 'THIRD',
      session: '2026/2027',
      newSession: false,
    });
    expect(nextTermOf({ name: 'THIRD', session: '2026/2027' })).toEqual({
      name: 'FIRST',
      session: '2027/2028',
      newSession: true,
    });
  });
});

describe('defaultPromotions', () => {
  it('moves every class up one, in the school’s order; the top class leaves', () => {
    expect(defaultPromotions([...CLASSES].reverse())).toEqual([
      { fromClassId: 'p5', toClassId: 'p6' },
      { fromClassId: 'p6', toClassId: 'j1' },
      { fromClassId: 'j1', toClassId: 's3' },
      { fromClassId: 's3', toClassId: null },
    ]);
  });
});

describe('planRollover', () => {
  const enrolments = [
    enrolment({ studentId: 'owes', classId: 'p5', balanceKobo: toKobo(4_500_000) }),
    enrolment({ studentId: 'credit', classId: 'p6', balanceKobo: toKobo(-500_000) }),
    enrolment({ studentId: 'paid', classId: 'j1' }),
    enrolment({ studentId: 'top', classId: 's3', balanceKobo: toKobo(1_000_000) }),
    enrolment({
      studentId: 'gone',
      classId: 'p5',
      status: 'WITHDRAWN',
      balanceKobo: toKobo(2_000_000),
    }),
  ];

  it('keeps everyone in their class within a session, carrying balances both ways', () => {
    const plan = planRollover({ enrolments, newSession: false, promotions: [] });
    expect(plan.moves.map((m) => [m.studentId, m.toClassId, m.openingBalanceKobo])).toEqual([
      ['owes', 'p5', 4_500_000],
      ['credit', 'p6', -500_000],
      ['paid', 'j1', 0],
      ['top', 's3', 1_000_000],
    ]);
    expect(plan.leaving).toEqual([]);
    expect(plan).toMatchObject({ arrearsKobo: 5_500_000, creditKobo: 500_000, notContinuing: 1 });
  });

  it('promotes at a new session, and lets the top class leave', () => {
    const plan = planRollover({
      enrolments,
      newSession: true,
      promotions: defaultPromotions(CLASSES),
    });
    expect(plan.moves.map((m) => [m.studentId, m.toClassId])).toEqual([
      ['owes', 'p6'],
      ['credit', 'j1'],
      ['paid', 's3'],
    ]);
    expect(plan.leaving).toEqual([{ studentId: 'top', balanceKobo: 1_000_000 }]);
    // A leaver's balance stays on the old term; it isn't carried.
    expect(plan.arrearsKobo).toBe(4_500_000);
  });

  it('follows the school’s own choices, such as repeating a class', () => {
    const plan = planRollover({
      enrolments,
      newSession: true,
      promotions: [
        { fromClassId: 'p5', toClassId: 'p5' },
        { fromClassId: 'p6', toClassId: 'j1' },
        { fromClassId: 'j1', toClassId: 's3' },
        { fromClassId: 's3', toClassId: null },
      ],
    });
    expect(plan.moves.find((m) => m.studentId === 'owes')?.toClassId).toBe('p5');
  });

  it('refuses a class with no decision at a new session', () => {
    expect(() =>
      planRollover({
        enrolments,
        newSession: true,
        promotions: [{ fromClassId: 'p5', toClassId: 'p6' }],
      }),
    ).toThrow(/where every class goes/);
  });
});
