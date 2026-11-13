import { generateBrookfield } from '@feewise/fixtures';
import { describe, expect, it } from 'vitest';
import { reconcile } from '../../src';
import { engineInput } from './from-fixture';

// The acceptance test (PLAN.md §7, CLAUDE.md): never edit the answer key to make this pass.

const fx = generateBrookfield();
const result = reconcile(engineInput(fx, fx.september));
const outcomeById = new Map(result.outcomes.map((o) => [o.creditId, o]));

describe('Brookfield, September', () => {
  it('auto-matches 240 of the 247 credits (97.2%)', () => {
    expect(result.outcomes).toHaveLength(247);
    expect(result.outcomes.filter((o) => o.status === 'AUTO_MATCHED')).toHaveLength(240);
  });

  it('flags exactly the 7 tricky credits, each for the reason the answer key gives, with nothing allocated', () => {
    const expected = fx.september.answerKey.filter(
      (e) => e.expected.status === 'NEEDS_CONFIRMATION',
    );
    const flagged = result.outcomes.filter((o) => o.status === 'NEEDS_CONFIRMATION');
    expect(flagged.map((o) => o.creditId).sort()).toEqual(expected.map((e) => e.rowRef).sort());
    for (const entry of expected) {
      const o = outcomeById.get(entry.rowRef)!;
      expect({ ref: entry.rowRef, flags: o.flags, allocations: o.allocations }).toEqual({
        ref: entry.rowRef,
        flags: [entry.expected.status === 'NEEDS_CONFIRMATION' ? entry.expected.flag : ''],
        allocations: [],
      });
    }
  });

  it('applies every auto-matched credit to exactly the students and amounts the answer key gives, by the same method', () => {
    for (const entry of fx.september.answerKey) {
      if (entry.expected.status !== 'AUTO_MATCHED') continue;
      const o = outcomeById.get(entry.rowRef)!;
      expect({ ref: entry.rowRef, method: o.method, allocations: o.allocations }).toEqual({
        ref: entry.rowRef,
        method: entry.expected.method,
        allocations: entry.expected.allocations.map((a) => ({
          studentId: a.studentRef,
          amountKobo: a.amountKobo,
        })),
      });
    }
  });

  it('suggests the likely child for the flagged credits where there is one', () => {
    for (const entry of fx.september.answerKey) {
      if (
        entry.expected.status !== 'NEEDS_CONFIRMATION' ||
        entry.expected.likelyStudentRefs.length === 0
      )
        continue;
      const o = outcomeById.get(entry.rowRef)!;
      for (const ref of entry.expected.likelyStudentRefs)
        expect({ ref: entry.rowRef, suggested: o.suggestion?.studentIds }).toEqual({
          ref: entry.rowRef,
          suggested: expect.arrayContaining([ref]),
        });
    }
  });
});

describe('Brookfield, October (remembered payer)', () => {
  it('auto-matches MUMMY TOBI through the payer remembered in September', () => {
    const tobiSept = fx.september.answerKey.find((e) => e.sender === 'FOLASADE BAKARE')!;
    const tobiRef =
      tobiSept.expected.status === 'NEEDS_CONFIRMATION'
        ? tobiSept.expected.likelyStudentRefs[0]!
        : '';
    const tobi = fx.students.find((s) => s.ref === tobiRef)!;

    // After September: everything auto-matched is applied, and the bursar confirmed MUMMY TOBI for Tobi.
    const paid = new Map<string, number>();
    for (const o of result.outcomes)
      for (const a of o.allocations)
        paid.set(a.studentId, (paid.get(a.studentId) ?? 0) + a.amountKobo);
    const septRow = fx.september.rows.find((r) => r.ref === tobiSept.rowRef)!;
    paid.set(tobiRef, (paid.get(tobiRef) ?? 0) + septRow.creditKobo!);

    const october = reconcile(
      engineInput(fx, fx.october, {
        paid,
        aliases: [
          { kind: 'SENDER', text: 'FOLASADE BAKARE', familyId: tobi.familyRef, studentId: tobiRef },
        ],
      }),
    );
    const octTobi = fx.october.answerKey.find((e) => e.sender === 'FOLASADE BAKARE')!;
    const o = october.outcomes.find((x) => x.creditId === octTobi.rowRef)!;
    expect(o).toMatchObject({ status: 'AUTO_MATCHED', viaRule: true, method: 'INSTALMENT' });
    expect(october.outcomes.every((x) => x.status === 'AUTO_MATCHED')).toBe(true);
    for (const entry of fx.october.answerKey) {
      if (entry.expected.status !== 'AUTO_MATCHED') continue;
      const out = october.outcomes.find((x) => x.creditId === entry.rowRef)!;
      expect(out.allocations).toEqual(
        entry.expected.allocations.map((a) => ({
          studentId: a.studentRef,
          amountKobo: a.amountKobo,
        })),
      );
      expect(out.method).toBe(entry.expected.method);
    }
  });
});
