import {
  normalisePhone,
  parseNairaToKobo,
  toKobo,
  type E164,
  type Kobo,
  type RosterMapping,
  type RosterSkippedRows,
  type RosterSkipReason,
} from '@feewise/shared';
import { normaliseHeader } from '../imports/reading/header-detect';
import type { RawTable } from '../imports/reading/readers';

// A school's student list -> students, parents and families. Pure, so every rule is unit-tested (PLAN.md §5).

export type RosterClass = { id: string; name: string; code: string; aliases: string[] };
export type RosterFeeItem = { id: string; name: string };

export type RosterStudent = {
  rowNumber: number;
  externalId: string | null;
  firstName: string;
  middleName: string | null;
  lastName: string;
  classId: string;
  familyCode: string | null;
  guardians: Array<{ name: string | null; phone: E164 | null }>;
  openingBalanceKobo: Kobo;
  feeItemIds: string[];
};

export type RosterRead = {
  students: RosterStudent[];
  skipped: RosterSkippedRows[];
  /** Skipped rows, in order, for the preview. */
  problems: Array<{
    rowNumber: number;
    reason: RosterSkipReason;
    cells: { first: string; last: string; classText: string };
  }>;
  unknownClasses: Array<{ text: string; rows: number }>;
  badPhones: number;
};

const REASON_ORDER: RosterSkipReason[] = [
  'NO_NAME',
  'NO_CLASS',
  'UNKNOWN_CLASS',
  'BAD_BALANCE',
  'DUPLICATE_ID',
];
const ROW_NUMBERS_PER_REASON = 20;

// ─── Suggesting columns ───

const PATTERNS = {
  firstName: /^(first ?names?|given names?|other names?|forenames?)$/,
  middleName: /^(middle ?names?|second name)$/,
  lastName: /^(surname|last ?name|family name)$/,
  fullName:
    /^(name|names|full ?name|student ?name|pupil ?name|name of (student|pupil|child)|child ?name)$/,
  className: /^(class|class ?name|grade|form|year ?group|arm|class arm)$/,
  studentId:
    /^(student ?id|pupil ?id|admission ?(no|number)|adm ?no|reg ?(no|number)|registration ?(no|number)|id)$/,
  familyCode: /^(family ?(code|id|no)|household ?(code|id))$/,
  guardianName:
    /^(parent|guardian|parent ?guardian|parent(?: ?s)? ?names?|guardian(?: ?s)? ?names?|mother|father|parent ?guardian ?\d|parent ?\d|guardian ?\d|parent ?guardian ?name ?\d?)$/,
  phone:
    /^(phone|phone ?\d|mobile|mobile ?\d|tel|telephone|gsm|phone ?(no|number)|parent(?: ?s)? ?(phone|mobile|gsm|tel)( ?no| ?number)?|guardian(?: ?s)? ?(phone|mobile)( ?no| ?number)?|whatsapp)$/,
  openingBalance:
    /^(arrears|opening ?balance|balance ?brought ?forward|b ?f|outstanding|owing|previous ?balance)$/,
};

/** A first guess at which column is which. Null when there's no name or class column to go on. */
export function suggestRosterMapping(
  table: RawTable,
  headerRowIndex: number,
  feeItems: RosterFeeItem[],
): RosterMapping | null {
  const header = (table.rows[headerRowIndex] ?? []).map(normaliseHeader);
  const first = (re: RegExp, after = -1) => {
    const index = header.findIndex((h, i) => i > after && re.test(h));
    return index < 0 ? null : index;
  };

  const firstName = first(PATTERNS.firstName);
  const lastName = first(PATTERNS.lastName);
  const fullName = first(PATTERNS.fullName);
  const className = first(PATTERNS.className);
  const separate = firstName !== null && lastName !== null;
  if (className === null || (!separate && fullName === null)) return null;

  const guardian1Name = first(PATTERNS.guardianName);
  const guardian1Phone = first(PATTERNS.phone);
  const guardian2Name = guardian1Name === null ? null : first(PATTERNS.guardianName, guardian1Name);
  const guardian2Phone = guardian1Phone === null ? null : first(PATTERNS.phone, guardian1Phone);
  // "Bus" heads the column for an extra called "School bus", and the other way round.
  const sameItem = (h: string, name: string) => {
    const n = normaliseHeader(name);
    return h !== '' && (h === n || n.split(' ').includes(h) || h.split(' ').includes(n));
  };

  return {
    headerRowIndex,
    nameMode: separate ? 'SEPARATE' : 'FULL',
    firstName: separate ? firstName : null,
    middleName: separate ? first(PATTERNS.middleName) : null,
    lastName: separate ? lastName : null,
    fullName: separate ? null : fullName,
    nameOrder: 'FIRST_LAST',
    className,
    studentId: first(PATTERNS.studentId),
    familyCode: first(PATTERNS.familyCode),
    guardian1Name,
    guardian1Phone,
    guardian2Name,
    guardian2Phone,
    openingBalance: first(PATTERNS.openingBalance),
    feeItems: feeItems.flatMap((item) => {
      const column = header.findIndex((h) => sameItem(h, item.name));
      return column < 0 ? [] : [{ feeItemId: item.id, column }];
    }),
  };
}

// ─── Classes and names ───

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Matches a class as the list writes it ("JSS-1", "nursery2", "N2") to one of the school's classes, or null. */
export function classMatcher(classes: RosterClass[]): (text: string) => string | null {
  const byKey = new Map<string, string>();
  for (const c of classes)
    for (const key of [c.name, c.code, ...c.aliases]) if (squash(key)) byKey.set(squash(key), c.id);
  return (text) => byKey.get(squash(text)) ?? null;
}

const titleCase = (word: string) =>
  word
    .toLowerCase()
    .replace(/(^|[-'’])(\p{L})/gu, (_, sep: string, letter: string) => sep + letter.toUpperCase());
const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).map(titleCase);

/** "Chioma Ada Okafor" or "OKAFOR Chioma Ada" (or "Okafor, Chioma") -> first, middle, last. Null with one name. */
export function splitFullName(
  text: string,
  order: RosterMapping['nameOrder'],
): { first: string; middle: string | null; last: string } | null {
  const comma = text.indexOf(',');
  if (comma > 0) {
    const last = words(text.slice(0, comma));
    const rest = words(text.slice(comma + 1));
    if (last.length === 0 || rest.length === 0) return null;
    return { first: rest[0]!, middle: rest.slice(1).join(' ') || null, last: last.join(' ') };
  }
  const parts = words(text);
  if (parts.length < 2) return null;
  return order === 'FIRST_LAST'
    ? {
        first: parts[0]!,
        middle: parts.slice(1, -1).join(' ') || null,
        last: parts[parts.length - 1]!,
      }
    : { first: parts[1]!, middle: parts.slice(2).join(' ') || null, last: parts[0]! };
}

// ─── Reading rows ───

const YES = new Set(['yes', 'y', 'true', '1', 'x', '✓', '✔']);

export function readRoster(
  table: RawTable,
  mapping: RosterMapping,
  context: { classes: RosterClass[]; feeItems: RosterFeeItem[] },
): RosterRead {
  const matchClass = classMatcher(context.classes);
  const knownItems = new Set(context.feeItems.map((f) => f.id));
  const cell = (cells: string[], index: number | null) =>
    index === null ? '' : (cells[index] ?? '').trim();
  const seenIds = new Set<string>();
  const unknown = new Map<string, number>();
  const students: RosterStudent[] = [];
  const problems: RosterRead['problems'] = [];
  let badPhones = 0;

  table.rows.slice(mapping.headerRowIndex + 1).forEach((cells, offset) => {
    if (cells.every((c) => c.trim() === '')) return;
    const rowNumber = mapping.headerRowIndex + offset + 2;

    const name =
      mapping.nameMode === 'FULL'
        ? splitFullName(cell(cells, mapping.fullName), mapping.nameOrder)
        : (() => {
            const first = words(cell(cells, mapping.firstName));
            const last = words(cell(cells, mapping.lastName));
            if (first.length === 0 || last.length === 0) return null;
            const middle = [...first.slice(1), ...words(cell(cells, mapping.middleName))].join(' ');
            return { first: first[0]!, middle: middle || null, last: last.join(' ') };
          })();
    const classText = cell(cells, mapping.className);
    const skip = (reason: RosterSkipReason) =>
      problems.push({
        rowNumber,
        reason,
        cells: {
          first: name?.first ?? cell(cells, mapping.firstName ?? mapping.fullName),
          last: name?.last ?? '',
          classText,
        },
      });

    if (!name) return skip('NO_NAME');
    if (!classText) return skip('NO_CLASS');
    const classId = matchClass(classText);
    if (!classId) {
      unknown.set(classText, (unknown.get(classText) ?? 0) + 1);
      return skip('UNKNOWN_CLASS');
    }
    const balanceText = cell(cells, mapping.openingBalance).replace(/^₦|^N(?=[\d,.]+$)/i, '');
    const balance =
      balanceText === '' || balanceText === '-' ? toKobo(0) : parseNairaToKobo(balanceText);
    if (balance === null) return skip('BAD_BALANCE');
    const externalId = cell(cells, mapping.studentId) || null;
    if (externalId) {
      if (seenIds.has(externalId.toUpperCase())) return skip('DUPLICATE_ID');
      seenIds.add(externalId.toUpperCase());
    }

    const guardians: RosterStudent['guardians'] = [];
    for (const [nameCol, phoneCol] of [
      [mapping.guardian1Name, mapping.guardian1Phone],
      [mapping.guardian2Name, mapping.guardian2Phone],
    ] as const) {
      const guardianName = cell(cells, nameCol);
      const phoneText = cell(cells, phoneCol);
      const phone = phoneText ? normalisePhone(phoneText) : null;
      if (phoneText && !phone) badPhones += 1;
      if (guardianName || phone)
        guardians.push({ name: guardianName ? words(guardianName).join(' ') : null, phone });
    }

    students.push({
      rowNumber,
      externalId,
      firstName: name.first,
      middleName: name.middle,
      lastName: name.last,
      classId,
      familyCode: cell(cells, mapping.familyCode) || null,
      guardians,
      openingBalanceKobo: balance,
      feeItemIds: mapping.feeItems
        .filter((f) => knownItems.has(f.feeItemId) && YES.has(cell(cells, f.column).toLowerCase()))
        .map((f) => f.feeItemId),
    });
  });

  const skipped = REASON_ORDER.flatMap((reason) => {
    const numbers = problems.filter((p) => p.reason === reason).map((p) => p.rowNumber);
    return numbers.length
      ? [{ reason, count: numbers.length, rowNumbers: numbers.slice(0, ROW_NUMBERS_PER_REASON) }]
      : [];
  });
  return {
    students,
    skipped,
    problems,
    unknownClasses: [...unknown].map(([text, rows]) => ({ text, rows })),
    badPhones,
  };
}

// ─── Families ───

type FamilyKeyed = { familyCode: string | null; guardians: Array<{ phone: string | null }> };

/**
 * Groups students into families, as lists of indexes in the order they first appear. A family-code column decides
 * on its own; without one, children who share any parent's phone are one family (when the operator agrees).
 */
export function groupFamilies(
  students: FamilyKeyed[],
  options: { groupByPhone: boolean },
): number[][] {
  const parent = students.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const join = (a: number, b: number) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  const byCode = students.some((s) => s.familyCode);
  const owner = new Map<string, number>();
  students.forEach((s, i) => {
    const keys = byCode
      ? s.familyCode
        ? [`code:${s.familyCode.toUpperCase()}`]
        : []
      : options.groupByPhone
        ? s.guardians.flatMap((g) => (g.phone ? [`phone:${g.phone}`] : []))
        : [];
    for (const key of keys) {
      const seen = owner.get(key);
      if (seen === undefined) owner.set(key, i);
      else join(seen, i);
    }
  });

  const groups = new Map<number, number[]>();
  students.forEach((_, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), i]);
  });
  return [...groups.values()];
}
