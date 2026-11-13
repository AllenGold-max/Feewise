import { readNarration, type Channel } from '@feewise/matching';
import {
  lagosDateTimeToIso,
  type Kobo,
  type LocalDate,
  type SkippedRows,
  type SkipReason,
  type StatementMapping,
} from '@feewise/shared';
import {
  detectDateFormat,
  parseBankDate,
  parseStatementAmount,
  type BankDate,
} from './reading/bank-values';
import { classifyHeader } from './reading/header-detect';
import type { RawTable } from './reading/readers';

// Turning a statement table into credits with a column mapping. Pure: the import job, the preview and the tests
// all go through applyMapping, so what the bursar previews is exactly what gets imported.

export type ParsedCredit = {
  /** 1-based row number in the file, as the bursar sees it in Excel. */
  rowNumber: number;
  valueDate: LocalDate;
  /** UTC instant, or null when the bank gives no times. */
  postedAt: string | null;
  amountKobo: Kobo;
  narration: string;
  senderName: string | null;
  reference: string | null;
  channel: Channel;
};

export type MappedRow =
  | { kind: 'CREDIT'; credit: ParsedCredit; time: string | null }
  | {
      kind: 'DEBIT';
      rowNumber: number;
      valueDate: LocalDate;
      amountKobo: Kobo;
      narration: string;
      time: string | null;
    }
  | { kind: 'SKIPPED'; rowNumber: number; reason: SkipReason; narration: string };

export type MappingResult = {
  credits: ParsedCredit[];
  debitCount: number;
  skipped: SkippedRows[];
  periodStart: LocalDate | null;
  periodEnd: LocalDate | null;
  hasTimes: boolean;
  /** Every non-blank data row in file order, for the preview. */
  rows: MappedRow[];
};

const REASON_ORDER: SkipReason[] = [
  'NO_DATE',
  'BAD_DATE',
  'NO_AMOUNT',
  'BAD_AMOUNT',
  'BOTH_AMOUNTS',
  'BAD_TYPE',
];
const DEBIT_MARKERS = ['DR', 'D', 'DEBIT'];
const ROW_NUMBERS_PER_REASON = 5;
const DATE_SAMPLE_ROWS = 50;

/** Guesses a mapping from the header names and the dates below them. Null if there's no date, narration and amount. */
export function suggestMapping(
  table: RawTable,
  headerRowIndex: number,
): { mapping: StatementMapping; dateAmbiguous: boolean } | null {
  const header = table.rows[headerRowIndex] ?? [];
  const columnOf = (category: string): number | null => {
    const index = header.findIndex((cell) => classifyHeader(cell, 'STATEMENT') === category);
    return index === -1 ? null : index;
  };

  const valueDate = columnOf('valueDate');
  const date = columnOf('date') ?? valueDate;
  const narration = columnOf('narration');
  const credit = columnOf('credit');
  const amount = columnOf('amount');
  const type = columnOf('type');
  if (date === null || narration === null || (credit === null && amount === null)) return null;

  const amounts: StatementMapping['amounts'] =
    credit !== null
      ? { style: 'SPLIT', credit, debit: columnOf('debit') }
      : type !== null
        ? { style: 'TYPE', amount: amount!, type, creditMarkers: ['CR', 'C', 'CREDIT'] }
        : { style: 'SIGNED', amount: amount! };

  const samples = table.rows
    .slice(headerRowIndex + 1, headerRowIndex + 1 + DATE_SAMPLE_ROWS)
    .map((row) => row[date] ?? '');
  const detected = detectDateFormat(samples);

  return {
    mapping: {
      headerRowIndex,
      date,
      valueDate: valueDate === date ? null : valueDate,
      narration,
      amounts,
      sender: columnOf('sender'),
      reference: columnOf('reference'),
      balance: columnOf('balance'),
      dateFormat: detected?.format ?? 'DD/MM/YYYY',
    },
    dateAmbiguous: detected ? detected.ambiguous : true,
  };
}

export function applyMapping(table: RawTable, mapping: StatementMapping): MappingResult {
  const rows: MappedRow[] = [];
  table.rows.slice(mapping.headerRowIndex + 1).forEach((cells, offset) => {
    if (cells.every((c) => c === '')) return;
    rows.push(mapRow(cells, mapping.headerRowIndex + offset + 2, mapping));
  });

  // Some exports put 00:00:00 on every row; that means "no time", not midnight.
  const hasTimes = rows.some(
    (r) => r.kind !== 'SKIPPED' && r.time !== null && r.time !== '00:00:00',
  );
  const credits = rows.flatMap((r) => {
    if (r.kind !== 'CREDIT') return [];
    return [
      {
        ...r.credit,
        postedAt: hasTimes && r.time ? lagosDateTimeToIso(r.credit.valueDate, r.time) : null,
      },
    ];
  });

  const dates = rows
    .flatMap((r) =>
      r.kind === 'CREDIT' ? [r.credit.valueDate] : r.kind === 'DEBIT' ? [r.valueDate] : [],
    )
    .sort();
  const skipped = REASON_ORDER.flatMap((reason) => {
    const numbers = rows.flatMap((r) =>
      r.kind === 'SKIPPED' && r.reason === reason ? [r.rowNumber] : [],
    );
    return numbers.length
      ? [{ reason, count: numbers.length, rowNumbers: numbers.slice(0, ROW_NUMBERS_PER_REASON) }]
      : [];
  });

  return {
    credits,
    debitCount: rows.filter((r) => r.kind === 'DEBIT').length,
    skipped,
    periodStart: dates[0] ?? null,
    periodEnd: dates[dates.length - 1] ?? null,
    hasTimes,
    rows,
  };
}

function mapRow(cells: string[], rowNumber: number, mapping: StatementMapping): MappedRow {
  const cell = (index: number | null) => (index === null ? '' : (cells[index] ?? '').trim());
  const narration = cell(mapping.narration);
  const skip = (reason: SkipReason): MappedRow => ({
    kind: 'SKIPPED',
    rowNumber,
    reason,
    narration,
  });

  const dateText = cell(mapping.date);
  if (!dateText) return skip('NO_DATE');
  const posted: BankDate | null = parseBankDate(dateText, mapping.dateFormat);
  if (!posted) return skip('BAD_DATE');
  const valueDate =
    (mapping.valueDate !== null &&
      parseBankDate(cell(mapping.valueDate), mapping.dateFormat)?.date) ||
    posted.date;

  const direction = readDirection(cells, mapping);
  if (typeof direction === 'string') return skip(direction);

  if (direction.kind === 'DEBIT')
    return {
      kind: 'DEBIT',
      rowNumber,
      valueDate,
      amountKobo: direction.kobo,
      narration,
      time: posted.time,
    };

  const read = readNarration(narration);
  return {
    kind: 'CREDIT',
    time: posted.time,
    credit: {
      rowNumber,
      valueDate,
      postedAt: null,
      amountKobo: direction.kobo,
      narration,
      senderName: cell(mapping.sender).toUpperCase() || read.sender,
      reference: cell(mapping.reference) || null,
      channel: read.channel,
    },
  };
}

function readDirection(
  cells: string[],
  mapping: StatementMapping,
): { kind: 'CREDIT' | 'DEBIT'; kobo: Kobo } | SkipReason {
  const at = (index: number | null) => (index === null ? '' : (cells[index] ?? ''));
  const amounts = mapping.amounts;

  if (amounts.style === 'SPLIT') {
    const credit = parseStatementAmount(at(amounts.credit));
    const debit = parseStatementAmount(at(amounts.debit));
    if (credit.kind === 'INVALID' || debit.kind === 'INVALID') return 'BAD_AMOUNT';
    if (credit.kind === 'AMOUNT' && debit.kind === 'AMOUNT') return 'BOTH_AMOUNTS';
    if (credit.kind === 'AMOUNT')
      return credit.kobo > 0 ? { kind: 'CREDIT', kobo: credit.kobo } : 'BAD_AMOUNT';
    if (debit.kind === 'AMOUNT') return { kind: 'DEBIT', kobo: Math.abs(debit.kobo) as Kobo };
    return 'NO_AMOUNT';
  }

  const amount = parseStatementAmount(at(amounts.amount));
  if (amount.kind === 'INVALID') return 'BAD_AMOUNT';
  if (amount.kind === 'EMPTY') return 'NO_AMOUNT';
  const kobo = Math.abs(amount.kobo) as Kobo;

  if (amounts.style === 'SIGNED') return { kind: amount.kobo > 0 ? 'CREDIT' : 'DEBIT', kobo };

  const marker = at(amounts.type).trim().toUpperCase();
  if (amounts.creditMarkers.map((m) => m.toUpperCase()).includes(marker))
    return { kind: 'CREDIT', kobo };
  if (DEBIT_MARKERS.includes(marker)) return { kind: 'DEBIT', kobo };
  return 'BAD_TYPE';
}
