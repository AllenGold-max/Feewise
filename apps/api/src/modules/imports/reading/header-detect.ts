import { createHash } from 'node:crypto';
import type { RawTable } from './readers';

export type TableKind = 'STATEMENT' | 'ROSTER';

const SCAN_ROWS = 30;

/** Lowercase, punctuation to spaces, single spaces: "Trans. Date" -> "trans date". */
export const normaliseHeader = (cell: string) =>
  cell
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

type Vocabulary = { categories: Record<string, RegExp>; required: string[][] };

// Each header cell can count towards one category. A header must cover every group in `required`
// (at least one category from each group).
const VOCABULARY: Record<TableKind, Vocabulary> = {
  STATEMENT: {
    categories: {
      // valueDate comes first: the general date pattern would also match "value date".
      valueDate: /^value (date|dt)$/,
      date: /^(trans(action)?|tran|txn|posted|posting|booking|entry)?\s?(date|dt)( posted)?$/,
      sender: /^(sender|sender name|originator|payer|depositor|remitter)$/,
      narration:
        /^(narration|remarks?|description|details|transaction details|particulars|memo|transaction description)$/,
      credit: /^(credits?|deposits?|money in|lodgements?|cr|credit amount|amount credited)$/,
      debit: /^(debits?|withdrawals?|money out|dr|debit amount|amount debited)$/,
      amount: /^(amount|transaction amount|amt)$/,
      type: /^(dr cr|cr dr|type|transaction type|tran type)$/,
      balance: /^(running )?balance$/,
      reference: /^(reference|ref|reference number|ref no|cheque no|cheque number|transaction id)$/,
    },
    required: [['date', 'valueDate'], ['narration'], ['credit', 'amount']],
  },
  ROSTER: {
    categories: {
      name: /^(first ?names?|given names?|other names?|surname|last ?name|student ?name|full ?name|names?|name of (student|pupil|child)|pupil ?name|child ?name)$/,
      class: /^(class|grade|form|class name|year group)$/,
      id: /^(student id|admission no|admission number|reg no|registration number|pupil id)$/,
      guardian:
        /^(parent|guardian|parent guardian( \d)?|parent guardian name|mother|father|parent name)$/,
      phone: /^(phone|phone \d|parent phone|mobile|telephone|tel|phone number|gsm)$/,
    },
    required: [['name'], ['class']],
  },
};

/** What a header cell holds, e.g. "Trans. Date" -> "date", "Remarks" -> "narration". Null if unrecognised. */
export function classifyHeader(cell: string, kind: TableKind): string | null {
  const text = normaliseHeader(cell);
  return Object.entries(VOCABULARY[kind].categories).find(([, re]) => re.test(text))?.[0] ?? null;
}

/** The index of the header row within the first 30 rows, or null if none looks like one. */
export function detectHeaderRow(table: RawTable, kind: TableKind): number | null {
  const { required } = VOCABULARY[kind];
  let best: { index: number; score: number } | null = null;

  table.rows.slice(0, SCAN_ROWS).forEach((row, index) => {
    const found = new Set<string>();
    for (const cell of row) {
      const category = classifyHeader(cell, kind);
      if (category) found.add(category);
    }
    if (!required.every((group) => group.some((c) => found.has(c)))) return;
    if (!best || found.size > best.score) best = { index, score: found.size };
  });

  return best === null ? null : (best as { index: number }).index;
}

/** A stable fingerprint of a header row's layout, used to remember column mappings per bank export. */
export function headerSignature(header: readonly string[]): string {
  const cells = header.map(normaliseHeader);
  while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
  return createHash('sha256').update(cells.join('|')).digest('hex').slice(0, 32);
}
