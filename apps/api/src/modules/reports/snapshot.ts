import {
  formatNaira,
  formatPercent,
  ratioBps,
  sumKobo,
  toKobo,
  type DebtorRow,
  type Kobo,
  type LocalDate,
  type ReportCredit,
  type ReportSnapshot,
  type ToConfirmRow,
} from '@feewise/shared';

// Every figure in the report, from plain data. Pure, so the numbers are tested on their own.

export type ReportStudent = {
  studentId: string;
  familyId: string;
  name: string;
  classId: string;
  expectedKobo: Kobo;
  paidKobo: Kobo;
  lastPaymentOn: LocalDate | null;
  phoneMasked: string | null;
  arrearsKobo: Kobo;
  discountLabel: string | null;
  hasOpenTransfer: boolean;
};

export type ReportInput = {
  schoolName: string;
  termLabel: string;
  asOf: LocalDate;
  statementPeriod: { start: LocalDate; end: LocalDate } | null;
  nextReportOn: LocalDate;
  classes: Array<{ id: string; name: string; sortOrder: number }>;
  students: ReportStudent[];
  credits: ReportCredit[];
  toConfirm: Array<ToConfirmRow & { likelyNotAFee: boolean }>;
};

const owed = (s: ReportStudent) => Math.max(0, s.expectedKobo - s.paidKobo);

export function buildSnapshot(input: ReportInput): ReportSnapshot {
  const { students } = input;
  const expectedKobo = sumKobo(students.map((s) => s.expectedKobo));
  const collectedKobo = sumKobo(students.map((s) => s.paidKobo));
  const owedKobo = sumKobo(students.map((s) => toKobo(owed(s))));
  const owing = students.filter((s) => owed(s) > 0);
  const toConfirmKobo = sumKobo(input.toConfirm.map((t) => t.amountKobo));
  const couldReduce = Math.min(
    owedKobo,
    input.toConfirm.filter((t) => !t.likelyNotAFee).reduce((sum, t) => sum + t.amountKobo, 0),
  );
  const collectedBps = ratioBps(collectedKobo, expectedKobo);

  const classes = new Map(input.classes.map((c) => [c.id, c]));
  const byClass = input.classes
    .map((c) => {
      const kids = students.filter((s) => s.classId === c.id);
      const expected = sumKobo(kids.map((s) => s.expectedKobo));
      const collected = sumKobo(kids.map((s) => s.paidKobo));
      return {
        classId: c.id,
        name: c.name,
        sortOrder: c.sortOrder,
        expectedKobo: expected,
        collectedKobo: collected,
        owedKobo: sumKobo(kids.map((s) => toKobo(owed(s)))),
        collectedBps: Math.min(10_000, ratioBps(collected, expected)),
        hasStudents: kids.length > 0,
      };
    })
    .filter((c) => c.hasStudents)
    .sort((a, b) => b.owedKobo - a.owedKobo || a.sortOrder - b.sortOrder)
    .map(({ sortOrder: _sortOrder, hasStudents: _hasStudents, ...c }, i) => ({
      ...c,
      highlight: i < 2 && c.owedKobo > 0,
    }));

  const debtors: DebtorRow[] = owing
    .map((s) => {
      const cls = classes.get(s.classId);
      return {
        studentId: s.studentId,
        familyId: s.familyId,
        name: s.name,
        className: cls?.name ?? '',
        classSortOrder: cls?.sortOrder ?? 0,
        expectedKobo: s.expectedKobo,
        paidKobo: s.paidKobo,
        balanceKobo: toKobo(owed(s)),
        lastPaymentOn: s.lastPaymentOn,
        phoneMasked: s.phoneMasked,
        note: noteFor(s),
      };
    })
    .sort((a, b) => b.balanceKobo - a.balanceKobo || a.name.localeCompare(b.name));

  const matched = input.credits.filter((c) => c.status === 'MATCHED');
  return {
    schoolName: input.schoolName,
    termLabel: input.termLabel,
    asOf: input.asOf,
    statementPeriod: input.statementPeriod,
    headline: `${input.schoolName} has collected ${formatPercent(collectedBps)} of this term’s fees. ${formatNaira(owedKobo, { compact: true })} is still owed.`,
    summary: {
      expectedKobo,
      studentCount: students.length,
      collectedKobo,
      collectedBps,
      owedKobo,
      owingCount: owing.length,
      paidInFullCount: students.filter((s) => s.expectedKobo > 0 && owed(s) === 0).length,
      partPaidCount: owing.filter((s) => s.paidKobo > 0).length,
      notPaidCount: owing.filter((s) => s.paidKobo === 0).length,
      toConfirmCount: input.toConfirm.length,
      toConfirmKobo,
      couldReduceOwedKobo: toKobo(couldReduce),
    },
    byClass,
    debtors,
    toConfirm: input.toConfirm
      .map(({ likelyNotAFee: _likelyNotAFee, ...t }) => t)
      .sort((a, b) =>
        (b.valueDate + (b.postedAt ?? '')).localeCompare(a.valueDate + (a.postedAt ?? '')),
      ),
    matching: {
      credits: input.credits.length,
      matched: matched.length,
      matchedBps: ratioBps(toKobo(matched.length), toKobo(input.credits.length)),
      direct: matched.filter((c) => c.method === 'DIRECT').length,
      instalment: matched.filter((c) => c.method === 'INSTALMENT').length,
      sibling: matched.filter((c) => c.method === 'SIBLING').length,
      waiting: input.credits.filter((c) => c.status === 'TO_CONFIRM').length,
      notFeeOrDuplicate: input.credits.filter(
        (c) => c.status === 'NOT_A_FEE' || c.status === 'DUPLICATE',
      ).length,
      viaRememberedPayer: matched.filter((c) => c.viaRememberedPayer).length,
      recordedByHand: matched.filter((c) => c.recordedByHand).length,
    },
    nextSteps: {
      toConfirmCount: input.toConfirm.length,
      familiesToRemind: new Set(owing.map((s) => s.familyId)).size,
      nextReportOn: input.nextReportOn,
    },
  };
}

function noteFor(s: ReportStudent): string | null {
  if (s.hasOpenTransfer) return 'May have a transfer waiting to be confirmed.';
  if (s.arrearsKobo > 0) return `Includes ${formatNaira(s.arrearsKobo)} from last term.`;
  return s.discountLabel;
}
