import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { reconcile } from '../src';
import { naira, World } from './builders';

// Engine invariants (CLAUDE.md), checked on random small schools and random payments.

const FIRST = [
  'Chioma',
  'Daniel',
  'Oluwaseun',
  'Adaeze',
  'Toluwani',
  'Musa',
  'Grace',
  'Kehinde',
  'Ifeoma',
  'Emmanuel',
];
const LAST = ['Okafor', 'Adeyemi', 'Bello', 'Eze', 'Danjuma', 'Adebayo'];
const PARENT = ['Funke', 'Uche', 'Segun', 'Ngozi', 'Bimpe'];

const arbitraryWorld = fc
  .record({
    families: fc.array(
      fc.record({
        last: fc.constantFrom(...LAST),
        parent: fc.constantFrom(...PARENT),
        kids: fc.array(
          fc.record({
            first: fc.constantFrom(...FIRST),
            fee: fc.integer({ min: 150, max: 270 }),
            extras: fc.constantFrom(0, 35, 60),
          }),
          { minLength: 1, maxLength: 3 },
        ),
      }),
      { minLength: 1, maxLength: 5 },
    ),
    credits: fc.array(
      fc.record({
        template: fc.integer({ min: 0, max: 7 }),
        family: fc.nat(),
        kid: fc.nat(),
        amount: fc.oneof(
          fc.integer({ min: 1, max: 700 }).map((k) => k * 1000),
          fc.constant(-1),
        ),
        day: fc.integer({ min: 1, max: 28 }),
        minute: fc.integer({ min: 0, max: 59 }),
      }),
      { maxLength: 15 },
    ),
  })
  .map(({ families, credits }) => {
    const w = new World();
    families.forEach((f, fi) => {
      w.family(`f${fi}`, `${f.parent} ${f.last}`);
      f.kids.forEach((k, ki) =>
        w.student({
          id: `s${fi}-${ki}`,
          family: `f${fi}`,
          first: k.first,
          last: f.last,
          fee: k.fee * 1000,
          extras: k.extras * 1000,
        }),
      );
    });
    credits.forEach((c, ci) => {
      const fi = c.family % families.length;
      const f = families[fi]!;
      const kid = f.kids[c.kid % f.kids.length]!;
      const fee = kid.fee * 1000;
      const amount = c.amount === -1 ? fee : c.amount; // sometimes exactly the fee
      const narrations = [
        `NIP TRANSFER FROM ${f.parent} ${f.last} / SCHOOL FEES`,
        `NIP TRANSFER FROM ${f.parent} ${f.last} / ${kid.first} ${f.last} FEES`,
        `TRF FROM SOMEONE / ${kid.first} FEES`,
        `TRF FROM SOMEONE / ${f.last} SCHOOL FEES`,
        `NIP TRANSFER FROM ${f.parent} ${f.last} / UNIFORM`,
        `TRF FROM ACME VENTURES LTD / SCHOOL FEES`,
        `CASH DEP PRY 3`,
        `MUMMY ${kid.first}`,
      ];
      w.credit(`c${ci}`, narrations[c.template]!.toUpperCase(), amount, {
        at: `2026-09-${String(c.day).padStart(2, '0')}T10:${String(c.minute).padStart(2, '0')}:00`,
      });
    });
    return w;
  });

describe('engine invariants', () => {
  it('auto-matched allocations always sum exactly to the payment, and are all positive', () => {
    fc.assert(
      fc.property(arbitraryWorld, (w) => {
        const amountById = new Map(w.credits.map((c) => [c.id, c.amountKobo]));
        for (const o of w.run()) {
          if (o.status !== 'AUTO_MATCHED') continue;
          expect(o.allocations.reduce((s, a) => s + a.amountKobo, 0)).toBe(
            amountById.get(o.creditId),
          );
          expect(o.allocations.every((a) => a.amountKobo > 0)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('never allocates a flagged payment, and every flagged payment says why', () => {
    fc.assert(
      fc.property(arbitraryWorld, (w) => {
        for (const o of w.run()) {
          if (o.status === 'NEEDS_CONFIRMATION') {
            expect(o.allocations).toEqual([]);
            expect(o.flags.length).toBeGreaterThan(0);
          } else {
            expect(o.flags).toEqual([]);
            expect(o.method).not.toBeNull();
          }
          expect(o.reasons.length + o.flags.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('never takes a student past what they owe through auto-matching', () => {
    fc.assert(
      fc.property(arbitraryWorld, (w) => {
        const applied = new Map<string, number>();
        for (const o of w.run())
          for (const a of o.allocations)
            applied.set(a.studentId, (applied.get(a.studentId) ?? 0) + a.amountKobo);
        for (const s of w.students)
          expect(applied.get(s.id) ?? 0).toBeLessThanOrEqual(s.expectedKobo);
      }),
      { numRuns: 200 },
    );
  });

  it('gives the same answer for the same input, in whatever order the credits arrive', () => {
    fc.assert(
      fc.property(arbitraryWorld, (w) => {
        const input = w.input();
        const forward = reconcile(input);
        expect(reconcile(input)).toEqual(forward);
        const reversed = reconcile({ ...input, credits: [...input.credits].reverse() });
        const byId = (r: typeof forward) => new Map(r.outcomes.map((o) => [o.creditId, o]));
        expect(byId(reversed)).toEqual(byId(forward));
      }),
      { numRuns: 100 },
    );
  });

  it('suggested splits always sum to the payment', () => {
    fc.assert(
      fc.property(arbitraryWorld, (w) => {
        const amountById = new Map(w.credits.map((c) => [c.id, c.amountKobo]));
        for (const o of w.run()) {
          const split = o.suggestion?.allocations ?? [];
          if (split.length > 0)
            expect(split.reduce((s, a) => s + a.amountKobo, 0)).toBe(amountById.get(o.creditId));
        }
      }),
      { numRuns: 200 },
    );
  });
});

it('reads naira helper correctly', () => {
  expect(naira(1.5)).toBe(150);
});
