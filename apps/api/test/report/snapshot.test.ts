import { asLocalDate, toKobo } from '@feewise/shared';
import { describe, expect, it } from 'vitest';
import {
  buildSnapshot,
  type ReportInput,
  type ReportStudent,
} from '../../src/modules/reports/snapshot';

const k = (naira: number) => toKobo(naira * 100);
const student = (
  o: Partial<ReportStudent> & {
    studentId: string;
    classId: string;
    expected: number;
    paid: number;
  },
): ReportStudent => ({
  familyId: o.familyId ?? `fam-${o.studentId}`,
  name: o.name ?? o.studentId,
  lastPaymentOn: o.lastPaymentOn ?? null,
  phoneMasked: o.phoneMasked ?? '0800 *** 1234',
  arrearsKobo: o.arrearsKobo ?? toKobo(0),
  discountLabel: o.discountLabel ?? null,
  hasOpenTransfer: o.hasOpenTransfer ?? false,
  expectedKobo: k(o.expected),
  paidKobo: k(o.paid),
  studentId: o.studentId,
  classId: o.classId,
});

const credit = (
  status: ReportInput['credits'][number]['status'],
  method: ReportInput['credits'][number]['method'] = null,
): Omit<ReportInput['credits'][number], 'amountKobo'> & { amountKobo: ReturnType<typeof k> } => ({
  status,
  method,
  viaRememberedPayer: false,
  recordedByHand: false,
  amountKobo: k(0),
});

const input = (overrides: Partial<ReportInput> = {}): ReportInput => ({
  schoolName: 'Brookfield Academy',
  termLabel: 'First Term 2026/2027',
  asOf: asLocalDate('2026-09-30'),
  statementPeriod: { start: asLocalDate('2026-09-01'), end: asLocalDate('2026-09-30') },
  nextReportOn: asLocalDate('2026-10-14'),
  classes: [
    { id: 'n2', name: 'Nursery 2', sortOrder: 2 },
    { id: 'p3', name: 'Primary 3', sortOrder: 5 },
    { id: 'j1', name: 'JSS 1', sortOrder: 9 },
  ],
  students: [
    student({
      studentId: 'ada',
      classId: 'n2',
      expected: 170_000,
      paid: 170_000,
      lastPaymentOn: asLocalDate('2026-09-03'),
    }),
    student({
      studentId: 'tobi',
      classId: 'p3',
      expected: 195_000,
      paid: 95_000,
      lastPaymentOn: asLocalDate('2026-09-11'),
      hasOpenTransfer: true,
    }),
    student({
      studentId: 'femi',
      classId: 'p3',
      expected: 195_000,
      paid: 0,
      arrearsKobo: k(45_000),
    }),
    student({ studentId: 'kemi', classId: 'j1', expected: 245_000, paid: 0, familyId: 'fam-tobi' }),
    student({ studentId: 'over', classId: 'j1', expected: 245_000, paid: 250_000 }),
  ],
  credits: [
    { ...credit('MATCHED', 'DIRECT'), amountKobo: k(170_000) },
    { ...credit('MATCHED', 'INSTALMENT'), viaRememberedPayer: true, amountKobo: k(95_000) },
    { ...credit('MATCHED', 'SIBLING'), amountKobo: k(250_000) },
    { ...credit('TO_CONFIRM'), amountKobo: k(100_000) },
    { ...credit('TO_CONFIRM'), amountKobo: k(38_500) },
    { ...credit('NOT_A_FEE'), amountKobo: k(5_000) },
    // Cash taken at the school office, recorded by hand: matched, but not by any matching method.
    { ...credit('MATCHED'), recordedByHand: true, amountKobo: k(20_000) },
  ],
  toConfirm: [
    {
      transferId: 'old',
      valueDate: asLocalDate('2026-09-11'),
      postedAt: null,
      amountKobo: k(100_000),
      narration: 'MUMMY TOBI',
      sender: 'X',
      likelyMatch: 'Tobi',
      whatToCheck: 'Check',
      likelyNotAFee: false,
    },
    {
      transferId: 'new',
      valueDate: asLocalDate('2026-09-24'),
      postedAt: null,
      amountKobo: k(38_500),
      narration: 'UNIFORM',
      sender: 'Y',
      likelyMatch: null,
      whatToCheck: 'Not fees',
      likelyNotAFee: true,
    },
  ],
  ...overrides,
});

describe('buildSnapshot', () => {
  const s = buildSnapshot(input());

  it('summarises expected, collected and owed', () => {
    expect(s.summary).toMatchObject({
      expectedKobo: k(1_050_000),
      studentCount: 5,
      collectedKobo: k(515_000),
      collectedBps: 4_905,
      owedKobo: k(540_000), // credits ("over" paid ₦5,000 extra) don't reduce what others owe
      owingCount: 3,
      paidInFullCount: 2,
      partPaidCount: 1,
      notPaidCount: 2,
      toConfirmCount: 2,
      toConfirmKobo: k(138_500),
      couldReduceOwedKobo: k(100_000), // the uniform payment is left out
    });
  });

  it('writes the one-sentence headline the brief asks for', () => {
    expect(s.headline).toBe(
      'Brookfield Academy has collected 49% of this term’s fees. ₦540,000 is still owed.',
    );
    const big = buildSnapshot(
      input({
        students: [
          student({ studentId: 'x', classId: 'p3', expected: 53_422_500, paid: 39_533_000 }),
        ],
      }),
    );
    expect(big.headline).toBe(
      'Brookfield Academy has collected 74% of this term’s fees. ₦13.9m is still owed.',
    );
  });

  it('sorts classes by what they still owe and highlights the top two', () => {
    expect(s.byClass.map((c) => [c.name, c.owedKobo / 100, c.collectedBps, c.highlight])).toEqual([
      ['Primary 3', 295_000, 2_436, true],
      ['JSS 1', 245_000, 5_102, true],
      ['Nursery 2', 0, 10_000, false],
    ]);
  });

  it('lists who still owes, largest balance first, with plain notes', () => {
    expect(s.debtors.map((d) => [d.studentId, d.balanceKobo / 100, d.note])).toEqual([
      ['kemi', 245_000, null],
      ['femi', 195_000, 'Includes ₦45,000 from last term.'],
      ['tobi', 100_000, 'May have a transfer waiting to be confirmed.'],
    ]);
  });

  it('lists transfers to confirm newest first', () => {
    expect(s.toConfirm.map((t) => t.transferId)).toEqual(['new', 'old']);
  });

  it('breaks down how payments were matched', () => {
    expect(s.matching).toEqual({
      credits: 7,
      matched: 4,
      matchedBps: 5_714,
      direct: 1,
      instalment: 1,
      sibling: 1,
      waiting: 2,
      notFeeOrDuplicate: 1,
      viaRememberedPayer: 1,
      recordedByHand: 1,
    });
  });

  it('counts families to remind once each', () => {
    expect(s.nextSteps).toEqual({
      toConfirmCount: 2,
      familiesToRemind: 2,
      nextReportOn: '2026-10-14',
    });
  });

  it('caps what confirming could reduce at what is owed', () => {
    const small = buildSnapshot(
      input({
        students: [student({ studentId: 'a', classId: 'p3', expected: 100_000, paid: 90_000 })],
        toConfirm: [
          {
            transferId: 't',
            valueDate: asLocalDate('2026-09-02'),
            postedAt: null,
            amountKobo: k(50_000),
            narration: '',
            sender: null,
            likelyMatch: null,
            whatToCheck: '',
            likelyNotAFee: false,
          },
        ],
      }),
    );
    expect(small.summary.couldReduceOwedKobo).toBe(k(10_000));
  });
});
