import {
  formatDateRange,
  type DateFormat,
  type ImportSummary,
  type SkippedRows,
  type SkipReason,
} from '@feewise/shared';

const WHY: Record<SkipReason, string> = {
  NO_DATE: 'had no date',
  BAD_DATE: 'had a date we couldn’t read',
  NO_AMOUNT: 'had no amount',
  BAD_AMOUNT: 'had an amount we couldn’t read',
  BOTH_AMOUNTS: 'had amounts in both money in and money out',
  BAD_TYPE: 'didn’t say whether money came in (CR) or went out (DR)',
};

export const SKIP_REASON_SHORT: Record<SkipReason, string> = {
  NO_DATE: 'No date',
  BAD_DATE: 'Unreadable date',
  NO_AMOUNT: 'No amount',
  BAD_AMOUNT: 'Unreadable amount',
  BOTH_AMOUNTS: 'Both in and out',
  BAD_TYPE: 'No CR/DR',
};

/** "2 rows had a date we couldn’t read (rows 4 and 10)." */
export function skippedSentence(s: SkippedRows): string {
  const rows = s.count === 1 ? '1 row' : `${s.count} rows`;
  const shown = s.rowNumbers;
  const more = s.count - shown.length;
  const list =
    more > 0
      ? `${shown.join(', ')} and ${more} more`
      : shown.length > 1
        ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
        : `${shown[0]}`;
  return `${rows} ${WHY[s.reason]} (${shown.length === 1 && more === 0 ? 'row' : 'rows'} ${list}).`;
}

const EXAMPLES: Record<DateFormat, string> = {
  'DD-MMM-YYYY': '01-Sep-2026',
  'DD/MM/YYYY': '30/09/2026 (day first)',
  'MM/DD/YYYY': '09/30/2026 (month first)',
  'YYYY-MM-DD': '2026-09-30',
  'DD-MM-YYYY': '30-09-2026',
  'DD.MM.YYYY': '30.09.2026',
};

export const dateFormatLabel = (format: DateFormat) => EXAMPLES[format];

export function importHeadline(s: ImportSummary): string {
  switch (s.status) {
    case 'UPLOADED':
    case 'NEEDS_MAPPING':
      return s.errorCode === 'NO_HEADER'
        ? 'We couldn’t find the column headings in this file.'
        : 'Waiting for you to check the columns.';
    case 'QUEUED':
    case 'PROCESSING':
      return 'Importing…';
    case 'FAILED':
      return 'Something went wrong importing this statement.';
    case 'DONE': {
      if (s.creditsCount === 0 && s.duplicatesSkipped > 0) {
        return `No new payments: all ${s.duplicatesSkipped} were already in Feewise from an earlier upload.`;
      }
      const payments = s.creditsCount === 1 ? '1 payment' : `${s.creditsCount} payments`;
      const bank = s.bankName ? ` from ${s.bankName}` : '';
      const period =
        s.periodStart && s.periodEnd ? `, ${formatDateRange(s.periodStart, s.periodEnd)}` : '';
      return `${payments} in${bank}${period}.`;
    }
  }
}
