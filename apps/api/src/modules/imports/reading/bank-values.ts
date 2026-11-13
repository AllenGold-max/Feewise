import {
  DATE_FORMATS,
  isLocalDate,
  parseNairaToKobo,
  type DateFormat,
  type Kobo,
  type LocalDate,
} from '@feewise/shared';

// Reading dates and amounts the way Nigerian bank exports write them. Pure functions.

export type BankDate = { date: LocalDate; time: string | null };

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const TIME = String.raw`(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AP]M))?)?`;
const PATTERNS: Record<DateFormat, { re: RegExp; order: 'DMY' | 'MDY' | 'YMD' }> = {
  'DD-MMM-YYYY': {
    re: new RegExp(String.raw`^(\d{1,2})[-\s]([A-Z]{3})[-\s](\d{4}|\d{2})${TIME}$`),
    order: 'DMY',
  },
  'DD/MM/YYYY': {
    re: new RegExp(String.raw`^(\d{1,2})/(\d{1,2})/(\d{4}|\d{2})${TIME}$`),
    order: 'DMY',
  },
  'MM/DD/YYYY': {
    re: new RegExp(String.raw`^(\d{1,2})/(\d{1,2})/(\d{4}|\d{2})${TIME}$`),
    order: 'MDY',
  },
  'YYYY-MM-DD': { re: new RegExp(String.raw`^(\d{4})-(\d{2})-(\d{2})${TIME}$`), order: 'YMD' },
  'DD-MM-YYYY': { re: new RegExp(String.raw`^(\d{1,2})-(\d{1,2})-(\d{4})${TIME}$`), order: 'DMY' },
  'DD.MM.YYYY': {
    re: new RegExp(String.raw`^(\d{1,2})\.(\d{1,2})\.(\d{4})${TIME}$`),
    order: 'DMY',
  },
};

export function parseBankDate(text: string, format: DateFormat): BankDate | null {
  const match = PATTERNS[format].re.exec(text.trim().toUpperCase());
  if (!match) return null;
  const [, a, b, c, hh, mm, ss, meridiem] = match;

  let year: number;
  let month: number;
  let day: number;
  const order = PATTERNS[format].order;
  if (order === 'YMD') [year, month, day] = [Number(a), Number(b), Number(c)];
  else {
    const monthPart = order === 'DMY' ? b! : a!;
    month = /^[A-Z]{3}$/.test(monthPart) ? MONTHS.indexOf(monthPart) + 1 : Number(monthPart);
    day = Number(order === 'DMY' ? a : b);
    year = Number(c!.length === 2 ? `20${c}` : c);
  }
  const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (!isLocalDate(date)) return null;

  if (hh === undefined) return { date, time: null };
  let hour = Number(hh);
  const minute = Number(mm);
  const second = ss === undefined ? 0 : Number(ss);
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem === 'PM' ? 12 : 0);
  }
  if (hour > 23 || minute > 59 || second > 59) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return { date, time: `${pad(hour)}:${pad(minute)}:${pad(second)}` };
}

/**
 * Picks the format that reads the most samples. When day/month and month/day read them equally well, assumes
 * day/month (how Nigerian banks write dates) and flags it so the preview can ask the bursar to check.
 */
export function detectDateFormat(
  samples: readonly string[],
): { format: DateFormat; ambiguous: boolean } | null {
  const filled = samples.map((s) => s.trim()).filter(Boolean);
  const scores = DATE_FORMATS.map((format) => ({
    format,
    count: filled.filter((s) => parseBankDate(s, format)).length,
  }));
  const best = Math.max(0, ...scores.map((s) => s.count));
  if (best === 0) return null;
  const winners = scores.filter((s) => s.count === best).map((s) => s.format);
  const ambiguous = winners.includes('DD/MM/YYYY') && winners.includes('MM/DD/YYYY');
  return { format: winners[0]!, ambiguous };
}

export type StatementAmount =
  { kind: 'AMOUNT'; kobo: Kobo } | { kind: 'EMPTY' } | { kind: 'INVALID' };

/** "1,234.50", "1,234.50 CR", "500.00 DR", "(5,000.00)", "NGN 1,234". Zero and "-" count as empty cells. */
export function parseStatementAmount(text: string): StatementAmount {
  let t = text.trim().toUpperCase();
  if (t === '' || /^-+$/.test(t)) return { kind: 'EMPTY' };

  let negative = false;
  if (t.startsWith('(') && t.endsWith(')')) {
    negative = true;
    t = t.slice(1, -1).trim();
  }
  const suffix = /^(.*?)\s*(CR|DR)$/.exec(t);
  if (suffix) {
    if (suffix[2] === 'DR') negative = !negative;
    t = suffix[1]!.trim();
  }

  const kobo = parseNairaToKobo(t);
  if (kobo === null) return { kind: 'INVALID' };
  if (kobo === 0) return { kind: 'EMPTY' };
  return { kind: 'AMOUNT', kobo: (negative ? -kobo : kobo) as Kobo };
}
