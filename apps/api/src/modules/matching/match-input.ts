import {
  DEFAULT_NON_FEE_WORDS,
  type EngineCredit,
  type EngineStudent,
  type ReconcileInput,
} from '@feewise/matching';
import {
  expectedForEnrolment,
  fromDbDate,
  fromDbKobo,
  sumKobo,
  toKobo,
  type Kobo,
} from '@feewise/shared';
import type { Prisma } from '@prisma/client';

// Database rows -> engine input. Kept free of I/O so the rules about what is (and isn't) re-decided are testable.

export const enrolmentForMatching = {
  student: {
    select: {
      firstName: true,
      middleName: true,
      lastName: true,
      knownAs: true,
      externalId: true,
      familyId: true,
    },
  },
  feeItems: { include: { feeItem: { select: { amountKobo: true } } } },
  discounts: true,
} satisfies Prisma.EnrolmentInclude;
export type MatchEnrolment = Prisma.EnrolmentGetPayload<{ include: typeof enrolmentForMatching }>;

export const transactionForMatching = {
  outcome: { select: { status: true } },
  allocations: { select: { enrolmentId: true, amountKobo: true } },
} satisfies Prisma.TransactionInclude;
export type MatchTransaction = Prisma.TransactionGetPayload<{
  include: typeof transactionForMatching;
}>;

export type MatchData = {
  schoolName: string;
  settings: unknown;
  classes: Array<{ id: string; name: string; code: string; aliases: string[] }>;
  families: Array<{ id: string; guardians: Array<{ fullName: string }> }>;
  classFees: Map<string, Kobo>;
  enrolments: MatchEnrolment[];
  transactions: MatchTransaction[];
  aliases: Array<{
    kind: 'SENDER' | 'NARRATION_PHRASE';
    normalisedText: string;
    familyId: string;
    studentId: string | null;
  }>;
};

export const DECIDED_BY_PEOPLE = new Set(['CONFIRMED', 'NOT_A_FEE', 'DUPLICATE']);

/** Credits the engine may decide: new ones, and ones still waiting for a person. Never a person's decision. */
export function isOpen(t: MatchTransaction): boolean {
  return !t.outcome || t.outcome.status === 'NEEDS_CONFIRMATION';
}

export function buildEngineInput(data: MatchData): ReconcileInput {
  const paid = new Map<string, number>();
  for (const t of data.transactions) {
    if (isOpen(t)) continue;
    for (const a of t.allocations)
      paid.set(a.enrolmentId, (paid.get(a.enrolmentId) ?? 0) + fromDbKobo(a.amountKobo));
  }

  // Remembered payers point at a student; the engine works in enrolments (one per student per term).
  const enrolmentOfStudent = new Map(data.enrolments.map((e) => [e.studentId, e.id]));

  const students: EngineStudent[] = data.enrolments.map((e) => {
    const extras = sumKobo(e.feeItems.map((f) => fromDbKobo(f.feeItem.amountKobo)));
    const expected = expectedForEnrolment({
      classFeeKobo: data.classFees.get(e.classId) ?? toKobo(0),
      feeItemsKobo: e.feeItems.map((f) => fromDbKobo(f.feeItem.amountKobo)),
      discounts: e.discounts.map((d) =>
        d.kind === 'PERCENT'
          ? { kind: 'PERCENT' as const, percentBps: d.percentBps ?? 0 }
          : { kind: 'FIXED' as const, amountKobo: fromDbKobo(d.amountKobo ?? 0n) },
      ),
      openingBalanceKobo: fromDbKobo(e.openingBalanceKobo),
    });
    return {
      id: e.id,
      familyId: e.student.familyId,
      classId: e.classId,
      firstName: e.student.firstName,
      middleName: e.student.middleName,
      lastName: e.student.lastName,
      knownAs: e.student.knownAs,
      externalId: e.student.externalId,
      expectedKobo: expected.expectedKobo,
      extrasKobo: extras,
      paidKobo: toKobo(paid.get(e.id) ?? 0),
    };
  });

  const toCredit = (t: MatchTransaction): EngineCredit => ({
    id: t.id,
    postedAt: t.postedAt?.toISOString() ?? null,
    valueDate: fromDbDate(t.valueDate),
    amountKobo: fromDbKobo(t.amountKobo),
    narration: t.narration,
    senderName: t.senderName,
  });

  const settings = (
    typeof data.settings === 'object' && data.settings !== null ? data.settings : {}
  ) as {
    nonFeeWords?: unknown;
    duplicateWindowMinutes?: unknown;
  };
  const nonFeeWords =
    Array.isArray(settings.nonFeeWords) && settings.nonFeeWords.every((w) => typeof w === 'string')
      ? settings.nonFeeWords
      : [...DEFAULT_NON_FEE_WORDS];
  const duplicateWindowMinutes =
    typeof settings.duplicateWindowMinutes === 'number' ? settings.duplicateWindowMinutes : 10;

  return {
    classes: data.classes,
    families: data.families.map((f) => ({
      id: f.id,
      guardianNames: f.guardians.map((g) => g.fullName),
    })),
    students,
    aliases: data.aliases.map((a) => ({
      kind: a.kind,
      text: a.normalisedText,
      familyId: a.familyId,
      studentId: a.studentId ? (enrolmentOfStudent.get(a.studentId) ?? null) : null,
    })),
    credits: data.transactions.filter(isOpen).map(toCredit),
    earlierCredits: data.transactions.filter((t) => !isOpen(t)).map(toCredit),
    settings: {
      schoolName: data.schoolName,
      nonFeeWords,
      duplicateWindowMinutes,
      minInstalmentKobo: toKobo(500_000),
    },
  };
}
