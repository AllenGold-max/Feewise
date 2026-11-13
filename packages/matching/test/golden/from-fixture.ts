import type { BrookfieldFixture, FixtureStatement } from '@feewise/fixtures';
import { toKobo } from '@feewise/shared';
import { DEFAULT_NON_FEE_WORDS, readNarration } from '../../src';
import type { EngineAlias, EngineCredit, ReconcileInput } from '../../src/types';

/** Builds engine input from the Brookfield fixture, the way the API builds it from the database. */
export function engineInput(
  fx: BrookfieldFixture,
  statement: FixtureStatement,
  options: { aliases?: EngineAlias[]; paid?: Map<string, number> } = {},
): ReconcileInput {
  const itemAmount = new Map(fx.feeItems.map((i) => [i.ref, i.amountKobo as number]));
  const credits: EngineCredit[] = statement.rows
    .filter((r) => r.creditKobo !== null)
    .map((r) => ({
      id: r.ref,
      postedAt: new Date(r.postedAt).toISOString(),
      valueDate: r.valueDate,
      amountKobo: r.creditKobo!,
      narration: r.remarks,
      senderName: readNarration(r.remarks).sender,
    }));

  return {
    classes: fx.classes.map((c) => ({ id: c.ref, name: c.name, code: c.code, aliases: c.aliases })),
    families: fx.families.map((f) => ({
      id: f.ref,
      guardianNames: fx.guardians.filter((g) => g.familyRef === f.ref).map((g) => g.fullName),
    })),
    students: fx.students.map((s) => ({
      id: s.ref,
      familyId: s.familyRef,
      classId: s.classRef,
      firstName: s.firstName,
      middleName: s.middleName,
      lastName: s.lastName,
      knownAs: s.knownAs,
      externalId: s.externalId,
      expectedKobo: s.expectedKobo,
      extrasKobo: toKobo(s.feeItemRefs.reduce((sum, ref) => sum + itemAmount.get(ref)!, 0)),
      paidKobo: toKobo(options.paid?.get(s.ref) ?? 0),
    })),
    aliases: options.aliases ?? [],
    credits,
    earlierCredits: [],
    settings: {
      schoolName: fx.school.name,
      nonFeeWords: [...DEFAULT_NON_FEE_WORDS],
      duplicateWindowMinutes: 10,
      minInstalmentKobo: toKobo(500_000),
    },
  };
}
