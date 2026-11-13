import { parseNairaToKobo, toKobo, type Kobo } from '@feewise/shared';

export type SplitRow = {
  studentId: string;
  name: string;
  className: string | null;
  balanceKobo: Kobo;
  amountText: string;
};

export type SplitCheck = {
  ready: boolean;
  /** Payment − parts. Positive: still to apply. Negative: parts add up to too much. */
  remainingKobo: number;
  allocations: Array<{ studentId: string; amountKobo: number }>;
  problem: 'NO_CHILDREN' | 'BAD_AMOUNT' | 'SAME_CHILD_TWICE' | 'LEFT_OVER' | 'TOO_MUCH' | null;
};

/** The split editor's rule: every part readable and above zero, each child once, adding up exactly to the payment. */
export function checkSplit(totalKobo: Kobo, rows: readonly SplitRow[]): SplitCheck {
  if (rows.length === 0)
    return { ready: false, remainingKobo: totalKobo, allocations: [], problem: 'NO_CHILDREN' };
  const amounts = rows.map((r) => parseNairaToKobo(r.amountText));
  const allocations = rows.map((r, i) => ({ studentId: r.studentId, amountKobo: amounts[i] ?? 0 }));
  const sum = allocations.reduce((s, a) => s + a.amountKobo, 0);
  const remainingKobo = toKobo(totalKobo - sum);

  const problem: SplitCheck['problem'] = amounts.some((a) => a === null || a <= 0)
    ? 'BAD_AMOUNT'
    : new Set(rows.map((r) => r.studentId)).size !== rows.length
      ? 'SAME_CHILD_TWICE'
      : remainingKobo > 0
        ? 'LEFT_OVER'
        : remainingKobo < 0
          ? 'TOO_MUCH'
          : null;
  return { ready: problem === null, remainingKobo, allocations, problem };
}
