import { splitKobo, toKobo } from '@feewise/shared';
import { guardianMatches, matchFirstName, nameTokens, type NameMatch } from './names/match';
import { parentOfPhrases, PARENT_WORDS } from './normalise/parent-of';
import { readNarration } from './normalise/sender';
import type {
  Allocation,
  EngineAlias,
  EngineCredit,
  EngineStudent,
  Flag,
  HardFlag,
  Method,
  Outcome,
  Reason,
  ReconcileInput,
  ReconcileResult,
  SoftFlag,
  Suggestion,
} from './types';

/** Bump whenever scoring or thresholds change, and record why in PLAN.md. */
export const ENGINE_VERSION = '1.2.0';

// Identity strengths (PLAN.md §6).
const SCORE = {
  STUDENT_ID: 95,
  ALIAS: 90,
  FULL_NAME: 85,
  FULL_NAME_CLOSE: 80,
  GUARDIAN: 80,
  SURNAME: 40,
  FIRST_NAME: 35,
} as const;
const CLASS_BONUS = 10;
/** An exact amount (balance, fee without extras, siblings' total) corroborates the identity. Confidence only. */
const EXACT_AMOUNT_BONUS = 10;
const EXACT_REASONS = new Set([
  'AMOUNT_IS_BALANCE',
  'AMOUNT_IS_FEE_WITHOUT_EXTRAS',
  'AMOUNT_IS_SIBLINGS_TOTAL',
]);
/** Identity needed to auto-credit, and how far ahead of every other family it must be. */
const STRONG = 75;
const MIN_GAP = 20;
const MAX_CHILDREN_FOR_SUBSETS = 8;

const STOP_WORDS = [
  'FEES',
  'FEE',
  'SCHOOL',
  'SCH',
  'SCHL',
  'TERM',
  'TERMS',
  'FIRST',
  'SECOND',
  'THIRD',
  'PAYMENT',
  'PAYMT',
  'PYMT',
  'PART',
  'INSTALMENT',
  'INSTALLMENT',
  'INSTAL',
  'BALANCE',
  'BAL',
  'FOR',
  'AND',
  'OF',
  'THE',
  'TO',
  'FROM',
  'BY',
  'NIP',
  'TRF',
  'TRANSFER',
  'CASH',
  'DEPOSIT',
  'DEP',
  'MOB',
  'POS',
  'REF',
  'KIDS',
  'KID',
  'CHILDREN',
  'CHILD',
  'TUITION',
  'PRY',
  'PRI',
  'NUR',
  'JSS',
  'JS',
  'SSS',
  'SS',
  'BASIC',
  'PRIMARY',
  'NURSERY',
  'CLASS',
  'YEAR',
  'SESSION',
  'WITH',
  'ON',
  'IN',
  'AT',
  'PLS',
  'PLEASE',
  'THANKS',
  'FULL',
  'HALF',
  'MY',
  'OUR',
  'MR',
  'MRS',
  'MISS',
  'DR',
  ...PARENT_WORDS,
];
const COMPANY_WORDS = new Set([
  'LTD',
  'LIMITED',
  'PLC',
  'VENTURES',
  'VENTURE',
  'ENTERPRISES',
  'ENTERPRISE',
  'NIG',
  'NIGERIA',
  'SERVICES',
  'SERVICE',
  'GLOBAL',
  'INTERNATIONAL',
  'INTL',
  'INVESTMENTS',
  'INVESTMENT',
  'CONCEPTS',
  'CONCEPT',
  'RESOURCES',
  'LOGISTICS',
  'COMPANY',
  'INDUSTRIES',
  'HOLDINGS',
  'GROUP',
  'SOLUTIONS',
  'TECHNOLOGIES',
  'CONSULTING',
  'CONSULTANTS',
  'ASSOCIATES',
  'PARTNERS',
  'AGENCY',
  'FOUNDATION',
  'TRADING',
  'STORES',
  'MFB',
]);

// ─── Context built once per run ──────────────────────────────────────────────

type Context = {
  input: ReconcileInput;
  students: EngineStudent[];
  studentOrder: Map<string, number>;
  familyStudents: Map<string, EngineStudent[]>;
  familyOrder: Map<string, number>;
  classPhrases: Array<{ classId: string; phrases: string[] }>;
  idPatterns: Array<{ studentId: string; re: RegExp }>;
  senderAliases: Map<string, EngineAlias[]>;
  phraseAliases: Array<{ alias: EngineAlias; phrase: string }>;
  stopWords: Set<string>;
  nonFeeWords: string[];
};

function buildContext(input: ReconcileInput): Context {
  const spacedWords = (text: string) =>
    text
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim();
  const familyStudents = new Map<string, EngineStudent[]>();
  for (const f of input.families) familyStudents.set(f.id, []);
  for (const s of input.students) {
    if (!familyStudents.has(s.familyId)) familyStudents.set(s.familyId, []);
    familyStudents.get(s.familyId)!.push(s);
  }
  const senderAliases = new Map<string, EngineAlias[]>();
  const phraseAliases: Context['phraseAliases'] = [];
  for (const alias of input.aliases) {
    if (alias.kind === 'SENDER') {
      const key = nameTokens(alias.text).join(' ');
      if (key) senderAliases.set(key, [...(senderAliases.get(key) ?? []), alias]);
    } else {
      const phrase = spacedWords(alias.text);
      if (phrase) phraseAliases.push({ alias, phrase });
    }
  }
  return {
    input,
    students: input.students,
    studentOrder: new Map(input.students.map((s, i) => [s.id, i])),
    familyStudents,
    familyOrder: new Map([...familyStudents.keys()].map((id, i) => [id, i])),
    classPhrases: input.classes.map((c) => ({
      classId: c.id,
      phrases: [...new Set([c.code, c.name, ...c.aliases].map(spacedWords).filter(Boolean))],
    })),
    idPatterns: input.students
      .filter((s) => s.externalId)
      .map((s) => ({
        studentId: s.id,
        re: new RegExp(`(^|[^A-Z0-9])${escapeRegExp(s.externalId!.toUpperCase())}($|[^A-Z0-9])`),
      })),
    senderAliases,
    phraseAliases,
    stopWords: new Set([...STOP_WORDS, ...nameTokens(input.settings.schoolName)]),
    nonFeeWords: input.settings.nonFeeWords.map((w) => w.toUpperCase()),
  };
}

// ─── Reading a narration ─────────────────────────────────────────────────────

type Reading = {
  /** Uppercase, spaces collapsed, "/" kept (student IDs). */
  raw: string;
  /** " WORD WORD " with single spaces, for phrase lookups. */
  spaced: string;
  words: string[];
  /** Words that could be names: no digits, no stop words. */
  nameWords: string[];
  classIds: string[];
  parentOf: Array<{ word: string; name: string }>;
};

function read(rest: string, ctx: Context): Reading {
  const upper = rest.toUpperCase();
  const words = upper
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  const spaced = ` ${words.join(' ')} `;
  return {
    raw: upper.replace(/\s+/g, ' ').trim(),
    spaced,
    words,
    nameWords: words.filter((w) => w.length >= 2 && !/\d/.test(w) && !ctx.stopWords.has(w)),
    classIds: ctx.classPhrases
      .filter((c) => c.phrases.some((p) => spaced.includes(` ${p} `)))
      .map((c) => c.classId),
    parentOf: parentOfPhrases(spaced),
  };
}

// ─── Evidence of who the payment is for ──────────────────────────────────────

type Evidence = {
  score: number;
  studentId: string | null;
  familyId: string | null;
  reason: Reason;
  alias: boolean;
};

type Identity = {
  evidence: Evidence[];
  /** Students named by at least a first name, with how well. */
  named: Map<string, NameMatch>;
  extraReasons: Reason[];
};

function gatherEvidence(text: Reading, senderTokens: string[], ctx: Context): Identity {
  const evidence: Evidence[] = [];
  const extraReasons: Reason[] = [];

  for (const { studentId, re } of ctx.idPatterns) {
    if (re.test(text.raw))
      evidence.push({
        score: SCORE.STUDENT_ID,
        studentId,
        familyId: null,
        reason: { code: 'STUDENT_ID', studentId },
        alias: false,
      });
  }

  const senderKey = senderTokens.join(' ');
  const aliases = [
    ...(senderKey ? (ctx.senderAliases.get(senderKey) ?? []) : []),
    ...ctx.phraseAliases
      .filter(({ phrase }) => text.spaced.includes(` ${phrase} `))
      .map(({ alias }) => alias),
  ];
  for (const a of aliases) {
    evidence.push({
      score: SCORE.ALIAS,
      studentId: a.studentId,
      familyId: a.studentId ? null : a.familyId,
      reason: {
        code: 'REMEMBERED_PAYER',
        familyId: a.familyId,
        studentId: a.studentId,
        text: a.text.toUpperCase(),
      },
      alias: true,
    });
  }

  const named = new Map<string, NameMatch>();
  const RANK: Record<NameMatch, number> = { EXACT: 3, NICKNAME: 2, CLOSE: 1 };
  for (const s of ctx.students) {
    let best: NameMatch | null = null;
    for (const word of text.nameWords) {
      const m = matchFirstName(word, s.firstName, s.knownAs);
      if (m && (!best || RANK[m] > RANK[best])) best = m;
    }
    if (!best) continue;
    named.set(s.id, best);
    if (text.nameWords.includes(s.lastName.toUpperCase())) {
      evidence.push({
        score: best === 'CLOSE' ? SCORE.FULL_NAME_CLOSE : SCORE.FULL_NAME,
        studentId: s.id,
        familyId: null,
        reason: { code: 'NAME_IN_NARRATION', studentId: s.id, how: best },
        alias: false,
      });
    } else {
      evidence.push({
        score: SCORE.FIRST_NAME,
        studentId: s.id,
        familyId: null,
        reason: { code: 'FIRST_NAME_ONLY', studentIds: [s.id] },
        alias: false,
      });
    }
  }

  for (const p of text.parentOf) {
    if (ctx.students.some((s) => matchFirstName(p.name, s.firstName, s.knownAs)))
      extraReasons.push({ code: 'PARENT_OF_CHILD', word: p.word, name: p.name });
  }

  const namedFamilies = new Set(
    [...named.keys()].map((id) => ctx.students[ctx.studentOrder.get(id)!]!.familyId),
  );
  const guardianFamilies = new Set<string>();
  for (const family of ctx.input.families) {
    const guardian = family.guardianNames.find((g) => guardianMatches(senderTokens, g));
    if (!guardian) continue;
    guardianFamilies.add(family.id);
    evidence.push({
      score: SCORE.GUARDIAN,
      studentId: null,
      familyId: family.id,
      reason: { code: 'SENDER_IS_GUARDIAN', familyId: family.id, guardianName: guardian },
      alias: false,
    });
  }

  // Surname without a first name, in the narration or the sender's name: weak, and shared by other families.
  const surnameHits = new Map<string, string[]>();
  for (const [familyId, kids] of ctx.familyStudents) {
    for (const surname of new Set(kids.map((k) => k.lastName.toUpperCase()))) {
      const inText = text.nameWords.includes(surname) && !namedFamilies.has(familyId);
      const inSender = senderTokens.includes(surname) && !guardianFamilies.has(familyId);
      if (inText || inSender)
        surnameHits.set(surname, [...(surnameHits.get(surname) ?? []), familyId]);
    }
  }
  for (const [surname, familyIds] of surnameHits) {
    for (const familyId of familyIds) {
      evidence.push({
        score: SCORE.SURNAME,
        studentId: null,
        familyId,
        reason: { code: 'SURNAME_ONLY', surname, familyIds },
        alias: false,
      });
    }
  }

  for (const classId of text.classIds) extraReasons.push({ code: 'CLASS_IN_NARRATION', classId });
  return { evidence, named, extraReasons };
}

type Ranked = { familyId: string; score: number };

function rankFamilies(
  identity: Identity,
  text: Reading,
  ctx: Context,
): { ranked: Ranked[]; studentScore: Map<string, number> } {
  const byStudent = new Map<string, number>();
  const byFamily = new Map<string, number>();
  for (const e of identity.evidence) {
    if (e.studentId) byStudent.set(e.studentId, Math.max(byStudent.get(e.studentId) ?? 0, e.score));
    if (e.familyId) byFamily.set(e.familyId, Math.max(byFamily.get(e.familyId) ?? 0, e.score));
  }
  const studentScore = new Map<string, number>();
  const familyScore = new Map<string, number>();
  for (const s of ctx.students) {
    const base = Math.max(byStudent.get(s.id) ?? 0, byFamily.get(s.familyId) ?? 0);
    if (base === 0) continue;
    const score = Math.min(100, base + (text.classIds.includes(s.classId) ? CLASS_BONUS : 0));
    studentScore.set(s.id, score);
    familyScore.set(s.familyId, Math.max(familyScore.get(s.familyId) ?? 0, score));
  }
  const ranked = [...familyScore.entries()]
    .map(([familyId, score]) => ({ familyId, score }))
    .sort(
      (a, b) =>
        b.score - a.score || ctx.familyOrder.get(a.familyId)! - ctx.familyOrder.get(b.familyId)!,
    );
  return { ranked, studentScore };
}

// ─── Fitting the amount ──────────────────────────────────────────────────────

type Ledger = { balance: Map<string, number>; paid: Map<string, number> };

type Fit =
  | { kind: 'MATCH'; method: Method; allocations: Allocation[]; reasons: Reason[] }
  | {
      kind: 'FLAG';
      flag: SoftFlag;
      reasons: Reason[];
      studentIds: string[];
      allocations: Allocation[];
    };

type Variant = { amount: number; reason: Reason };

function variants(s: EngineStudent, ledger: Ledger): Variant[] {
  const balance = ledger.balance.get(s.id)!;
  const out: Variant[] = [];
  if (balance > 0)
    out.push({ amount: balance, reason: { code: 'AMOUNT_IS_BALANCE', studentId: s.id } });
  const withoutExtras = balance - s.extrasKobo;
  if (s.extrasKobo > 0 && withoutExtras > 0 && ledger.paid.get(s.id) === 0) {
    out.push({
      amount: withoutExtras,
      reason: { code: 'AMOUNT_IS_FEE_WITHOUT_EXTRAS', studentId: s.id, extrasKobo: s.extrasKobo },
    });
  }
  return out;
}

const allocation = (studentId: string, amount: number): Allocation => ({
  studentId,
  amountKobo: toKobo(amount),
});

function childFit(s: EngineStudent, amount: number, ledger: Ledger, minInstalment: number): Fit {
  const balance = ledger.balance.get(s.id)!;
  const exact = variants(s, ledger).find((v) => v.amount === amount);
  if (exact) {
    return {
      kind: 'MATCH',
      method: ledger.paid.get(s.id) === 0 ? 'DIRECT' : 'INSTALMENT',
      allocations: [allocation(s.id, amount)],
      reasons: [exact.reason],
    };
  }
  if (amount > balance) {
    return {
      kind: 'FLAG',
      flag: 'OVERPAYMENT',
      reasons: [
        { code: 'AMOUNT_OVER_BALANCE', studentId: s.id, balanceKobo: toKobo(Math.max(0, balance)) },
      ],
      studentIds: [s.id],
      allocations: [allocation(s.id, amount)],
    };
  }
  if (amount < minInstalment)
    return {
      kind: 'FLAG',
      flag: 'AMOUNT_FITS_NOBODY',
      reasons: [],
      studentIds: [s.id],
      allocations: [],
    };
  return {
    kind: 'MATCH',
    method: 'INSTALMENT',
    allocations: [allocation(s.id, amount)],
    reasons: [
      {
        code: 'PART_PAYMENT',
        studentId: s.id,
        balanceBeforeKobo: toKobo(balance),
        balanceAfterKobo: toKobo(balance - amount),
      },
    ],
  };
}

/** Sets of 2+ children whose balances (with or without extras) add up to exactly the amount. */
function exactSubsets(
  children: EngineStudent[],
  amount: number,
  ledger: Ledger,
): Array<{ parts: Array<{ s: EngineStudent; v: Variant }> }> {
  if (children.length < 2 || children.length > MAX_CHILDREN_FOR_SUBSETS) return [];
  const found: Array<{ parts: Array<{ s: EngineStudent; v: Variant }> }> = [];
  const options = children.map((s) => variants(s, ledger));
  for (let mask = 1; mask < 1 << children.length; mask++) {
    const members = children.map((_, i) => i).filter((i) => mask & (1 << i));
    if (members.length < 2) continue;
    const walk = (k: number, sum: number, parts: Array<{ s: EngineStudent; v: Variant }>) => {
      if (found.length > 1 || sum > amount) return;
      if (k === members.length) {
        if (sum === amount) found.push({ parts });
        return;
      }
      for (const v of options[members[k]!]!)
        walk(k + 1, sum + v.amount, [...parts, { s: children[members[k]!]!, v }]);
    };
    walk(0, 0, []);
    if (found.length > 1) break;
  }
  return found;
}

function siblingMatch(parts: Array<{ s: EngineStudent; v: Variant }>): Fit {
  return {
    kind: 'MATCH',
    method: 'SIBLING',
    allocations: parts.map((p) => allocation(p.s.id, p.v.amount)),
    reasons: [{ code: 'AMOUNT_IS_SIBLINGS_TOTAL', studentIds: parts.map((p) => p.s.id) }],
  };
}

/** Several named children: the amount must be exactly their total. */
function namedFit(
  children: EngineStudent[],
  amount: number,
  ledger: Ledger,
  minInstalment: number,
): Fit {
  const owing = children.filter((s) => ledger.balance.get(s.id)! > 0);
  if (owing.length === 0) return childFit(children[0]!, amount, ledger, minInstalment);
  if (owing.length === 1) return childFit(owing[0]!, amount, ledger, minInstalment);
  const subsets = exactSubsets(owing, amount, ledger);
  const all = subsets.find((x) => x.parts.length === owing.length);
  if (all || subsets.length === 1) return siblingMatch((all ?? subsets[0]!).parts);

  const balances = owing.map((s) => toKobo(ledger.balance.get(s.id)!));
  const total = balances.reduce((a, b) => a + b, 0);
  const split = splitKobo(toKobo(amount), balances);
  return {
    kind: 'FLAG',
    flag: 'SIBLING_AMOUNT_MISMATCH',
    reasons:
      amount < total
        ? [
            {
              code: 'SIBLINGS_SHORT',
              studentIds: owing.map((s) => s.id),
              shortByKobo: toKobo(total - amount),
            },
          ]
        : [],
    studentIds: owing.map((s) => s.id),
    allocations: owing.map((s, i) => allocation(s.id, split[i]!)),
  };
}

/** Only the family is known (e.g. the sender is a parent): the amount has to say which child or children. */
function familyFit(
  children: EngineStudent[],
  amount: number,
  ledger: Ledger,
  minInstalment: number,
): Fit {
  const owing = children.filter((s) => ledger.balance.get(s.id)! > 0);
  const singles = owing.filter((s) => variants(s, ledger).some((v) => v.amount === amount));
  if (singles.length === 1) return childFit(singles[0]!, amount, ledger, minInstalment);
  if (singles.length > 1)
    return {
      kind: 'FLAG',
      flag: 'WHICH_CHILD',
      reasons: [],
      studentIds: singles.map((s) => s.id),
      allocations: [],
    };

  const subsets = exactSubsets(owing, amount, ledger);
  if (subsets.length === 1) return siblingMatch(subsets[0]!.parts);
  if (subsets.length > 1)
    return {
      kind: 'FLAG',
      flag: 'WHICH_CHILD',
      reasons: [],
      studentIds: owing.map((s) => s.id),
      allocations: [],
    };

  if (owing.length === 1) return childFit(owing[0]!, amount, ledger, minInstalment);
  if (owing.length === 0) {
    const first = children[0]!;
    return {
      kind: 'FLAG',
      flag: 'OVERPAYMENT',
      reasons: [{ code: 'AMOUNT_OVER_BALANCE', studentId: first.id, balanceKobo: toKobo(0) }],
      studentIds: children.map((s) => s.id),
      allocations: [],
    };
  }
  return {
    kind: 'FLAG',
    flag: 'WHICH_CHILD',
    reasons: [],
    studentIds: owing.map((s) => s.id),
    allocations: [],
  };
}

// ─── Hard flags ──────────────────────────────────────────────────────────────

type Seen = { credit: EngineCredit; key: string };

const senderKey = (credit: EngineCredit, sender: string) =>
  sender
    ? `S:${nameTokens(sender).join(' ')}`
    : `N:${credit.narration.toUpperCase().replace(/\s+/g, ' ').trim()}`;

function findDuplicate(
  credit: EngineCredit,
  key: string,
  seen: Seen[],
  windowMinutes: number,
): { creditId: string; minutesApart: number | null } | null {
  for (let i = seen.length - 1; i >= 0; i--) {
    const other = seen[i]!;
    if (
      other.key !== key ||
      other.credit.amountKobo !== credit.amountKobo ||
      other.credit.id === credit.id
    )
      continue;
    // A duplicate repeats an earlier payment. Credits from earlier runs can be later in time (e.g. the repeat a
    // person already marked as a duplicate), and must never make the original look like the copy.
    if (creditOrder(other.credit, credit) >= 0) continue;
    if (credit.postedAt && other.credit.postedAt) {
      const minutes =
        Math.abs(Date.parse(credit.postedAt) - Date.parse(other.credit.postedAt)) / 60_000;
      if (minutes <= windowMinutes)
        return { creditId: other.credit.id, minutesApart: Math.round(minutes) };
    } else if (credit.valueDate === other.credit.valueDate) {
      return { creditId: other.credit.id, minutesApart: null };
    }
  }
  return null;
}

function nonFeeWords(text: Reading, ctx: Context): string[] {
  const found: string[] = [];
  for (const word of text.words) {
    const hit = ctx.nonFeeWords.find((w) => word === w || word === `${w}S` || `${word}S` === w);
    if (hit && !found.includes(hit)) found.push(hit);
  }
  return found;
}

// ─── Deciding one credit ─────────────────────────────────────────────────────

function decide(credit: EngineCredit, ctx: Context, ledger: Ledger, seen: Seen[]): Outcome {
  const { settings } = ctx.input;
  const amount = credit.amountKobo;
  const min = settings.minInstalmentKobo;
  const parts = readNarration(credit.narration);
  const sender = (credit.senderName ?? parts.sender ?? '').toUpperCase().trim();
  const senderTokens = nameTokens(sender);
  const text = read(parts.rest, ctx);

  const identity = gatherEvidence(text, senderTokens, ctx);
  const { ranked, studentScore } = rankFamilies(identity, text, ctx);
  const top = ranked[0];
  const runnerUp = ranked[1]?.score ?? 0;

  // What the amount says for the most likely family, used both to decide and to suggest.
  let fit: Fit | null = null;
  let chosen: string[] = [];
  if (top) {
    const kids = ctx.familyStudents.get(top.familyId) ?? [];
    const studentLevel = (minScore: number) =>
      kids.filter((k) =>
        identity.evidence.some((e) => e.studentId === k.id && e.score >= minScore),
      );
    const pinned = studentLevel(STRONG);
    const named = studentLevel(1);
    const focus = pinned.length > 0 ? pinned : named;
    fit =
      focus.length === 1
        ? childFit(focus[0]!, amount, ledger, min)
        : focus.length > 1
          ? namedFit(focus, amount, ledger, min)
          : familyFit(kids, amount, ledger, min);
    chosen = fit.kind === 'MATCH' ? fit.allocations.map((a) => a.studentId) : fit.studentIds;
  }

  // Hard flags: any one blocks auto-crediting.
  const hard: HardFlag[] = [];
  const hardReasons: Reason[] = [];
  const key = senderKey(credit, sender);
  const duplicate = findDuplicate(credit, key, seen, settings.duplicateWindowMinutes);
  if (duplicate) {
    hard.push('POSSIBLE_DUPLICATE');
    hardReasons.push({
      code: 'DUPLICATE_OF',
      creditId: duplicate.creditId,
      minutesApart: duplicate.minutesApart,
    });
  }
  const nonFee = nonFeeWords(text, ctx);
  if (nonFee.length > 0) {
    hard.push('NON_FEE_NARRATION');
    hardReasons.push({ code: 'NON_FEE_WORDS', words: nonFee });
  }
  const hasStudentLevel = identity.evidence.some((e) => e.studentId !== null);
  const fitsExactly = (s: EngineStudent) => variants(s, ledger).some((v) => v.amount === amount);
  if (senderTokens.some((t) => COMPANY_WORDS.has(t)) && !hasStudentLevel) {
    hard.push('COMPANY_PAYER_NO_CHILD');
    hardReasons.push({ code: 'COMPANY_SENDER', sender });
    chosen = ctx.students.filter(fitsExactly).map((s) => s.id);
  }
  if (
    parts.channel === 'CASH' &&
    text.classIds.length > 0 &&
    !hasStudentLevel &&
    (top?.score ?? 0) < STRONG
  ) {
    hard.push('CASH_DEPOSIT_CLASS_ONLY');
    const classId = text.classIds[0]!;
    const fitting = ctx.students
      .filter((s) => s.classId === classId && fitsExactly(s))
      .map((s) => s.id);
    hardReasons.push({ code: 'CASH_WITH_CLASS_ONLY', classId, fittingStudentIds: fitting });
    chosen = fitting;
  }

  const confidence = top?.score ?? 0;
  const identityReasons = mergeReasons([
    ...identity.evidence.map((e) => e.reason),
    ...identity.extraReasons,
  ]);

  if (hard.length > 0) {
    const action = hard.includes('POSSIBLE_DUPLICATE')
      ? 'DUPLICATE'
      : hard.includes('NON_FEE_NARRATION')
        ? 'NOT_A_FEE'
        : 'APPLY';
    return flagged(credit, hard, confidence, [...hardReasons, ...identityReasons], {
      action,
      studentIds: action === 'NOT_A_FEE' ? [] : chosen,
      allocations:
        action === 'APPLY' && chosen.length === 1 ? [allocation(chosen[0]!, amount)] : [],
      duplicateOf: duplicate?.creditId ?? null,
    });
  }

  if (!top || !fit) return flagged(credit, ['NO_IDENTITY'], 0, identityReasons, null);

  if (top.score < STRONG || top.score - runnerUp < MIN_GAP) {
    const ambiguous = runnerUp > 0 && top.score - runnerUp < MIN_GAP;
    if (ambiguous) {
      const close = ranked.filter((r) => top.score - r.score < MIN_GAP).map((r) => r.familyId);
      const candidates = ctx.students
        .filter((s) => close.includes(s.familyId) && fitsExactly(s))
        .map((s) => s.id);
      return flagged(credit, ['AMBIGUOUS_FAMILY'], confidence, identityReasons, {
        action: 'APPLY',
        studentIds: candidates,
        allocations: candidates.length === 1 ? [allocation(candidates[0]!, amount)] : [],
        duplicateOf: null,
      });
    }
    return flagged(credit, ['WEAK_IDENTITY'], confidence, [...identityReasons, ...fit.reasons], {
      action: 'APPLY',
      studentIds: chosen,
      allocations: fit.allocations,
      duplicateOf: null,
    });
  }

  if (fit.kind === 'FLAG') {
    return flagged(credit, [fit.flag], confidence, [...identityReasons, ...fit.reasons], {
      action: 'APPLY',
      studentIds: fit.studentIds,
      allocations: fit.allocations,
      duplicateOf: null,
    });
  }

  // Auto-match: keep only the reasons about the family and children it was applied to.
  const applied = new Set(fit.allocations.map((a) => a.studentId));
  const relevant = identity.evidence.filter(
    (e) => (e.studentId !== null && applied.has(e.studentId)) || e.familyId === top.familyId,
  );
  for (const a of fit.allocations) {
    ledger.balance.set(a.studentId, ledger.balance.get(a.studentId)! - a.amountKobo);
    ledger.paid.set(a.studentId, ledger.paid.get(a.studentId)! + a.amountKobo);
  }
  const identityScore = Math.max(
    ...fit.allocations.map((a) => studentScore.get(a.studentId) ?? confidence),
    0,
  );
  const exactAmount = fit.reasons.some((r) => EXACT_REASONS.has(r.code));
  return {
    creditId: credit.id,
    status: 'AUTO_MATCHED',
    method: fit.method,
    viaRule: relevant.some((e) => e.alias),
    confidence: Math.min(100, identityScore + (exactAmount ? EXACT_AMOUNT_BONUS : 0)),
    reasons: mergeReasons([
      ...relevant.map((e) => e.reason),
      ...identity.extraReasons,
      ...fit.reasons,
    ]),
    flags: [],
    allocations: fit.allocations,
    suggestion: null,
  };
}

function flagged(
  credit: EngineCredit,
  flags: Flag[],
  confidence: number,
  reasons: Reason[],
  suggestion: Suggestion | null,
): Outcome {
  return {
    creditId: credit.id,
    status: 'NEEDS_CONFIRMATION',
    method: null,
    viaRule: false,
    confidence,
    reasons: mergeReasons(reasons),
    flags,
    allocations: [],
    suggestion,
  };
}

/** One FIRST_NAME_ONLY reason listing every child, one SURNAME_ONLY per surname, no exact repeats. */
function mergeReasons(reasons: Reason[]): Reason[] {
  const out: Reason[] = [];
  const seen = new Set<string>();
  const firstNames: string[] = [];
  for (const r of reasons) {
    if (r.code === 'FIRST_NAME_ONLY') {
      for (const id of r.studentIds) if (!firstNames.includes(id)) firstNames.push(id);
      continue;
    }
    const key = JSON.stringify(r);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  if (firstNames.length > 0) out.push({ code: 'FIRST_NAME_ONLY', studentIds: firstNames });
  return out;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ─── The engine ──────────────────────────────────────────────────────────────

/**
 * Decides every credit: auto-match it to student(s), or flag it for a person with the reason and a suggestion.
 * Pure and deterministic: no I/O, no clock, no randomness. Credits are taken in time order so part payments are
 * judged against the running balance. Nothing with any flag is ever allocated.
 */
export function reconcile(input: ReconcileInput): ReconcileResult {
  const ctx = buildContext(input);
  const ledger: Ledger = {
    balance: new Map(input.students.map((s) => [s.id, s.expectedKobo - s.paidKobo])),
    paid: new Map(input.students.map((s) => [s.id, s.paidKobo as number])),
  };
  const seen: Seen[] = input.earlierCredits.map((c) => ({
    credit: c,
    key: senderKey(
      c,
      (c.senderName ?? readNarration(c.narration).sender ?? '').toUpperCase().trim(),
    ),
  }));

  const ordered = [...input.credits].sort(creditOrder);
  const byId = new Map<string, Outcome>();
  for (const credit of ordered) {
    const sender = (credit.senderName ?? readNarration(credit.narration).sender ?? '')
      .toUpperCase()
      .trim();
    byId.set(credit.id, decide(credit, ctx, ledger, seen));
    seen.push({ credit, key: senderKey(credit, sender) });
  }
  return { engineVersion: ENGINE_VERSION, outcomes: input.credits.map((c) => byId.get(c.id)!) };
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Time order: value date, then time, then ID, so ties never depend on input order. */
function creditOrder(a: EngineCredit, b: EngineCredit): number {
  return (
    compare(a.valueDate, b.valueDate) ||
    compare(a.postedAt ?? '', b.postedAt ?? '') ||
    compare(a.id, b.id)
  );
}
