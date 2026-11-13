import type { Kobo, LocalDate } from '@feewise/shared';

// ─── Input ───────────────────────────────────────────────────────────────────

export type EngineClass = { id: string; name: string; code: string; aliases: string[] };

export type EngineFamily = { id: string; guardianNames: string[] };

export type EngineStudent = {
  id: string;
  familyId: string;
  classId: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  /** Short forms the school gave us, e.g. "Tobi". */
  knownAs: string[];
  externalId: string | null;
  /** What the student owes this term: fees + extras + arrears − discounts. */
  expectedKobo: Kobo;
  /** The optional extras (bus, feeding) inside expectedKobo. Parents sometimes pay without them. */
  extrasKobo: Kobo;
  /** Already applied to this student before this run (people's decisions, earlier runs). */
  paidKobo: Kobo;
};

/** A remembered payer, learned when a person confirms a transfer. */
export type EngineAlias = {
  kind: 'SENDER' | 'NARRATION_PHRASE';
  text: string;
  familyId: string;
  studentId: string | null;
};

export type EngineCredit = {
  id: string;
  /** UTC instant, or null when the bank gives no time. */
  postedAt: string | null;
  valueDate: LocalDate;
  amountKobo: Kobo;
  narration: string;
  /** As the importer extracted it; when null the engine reads it from the narration. */
  senderName: string | null;
};

export type EngineSettings = {
  /** The school's own name, ignored when reading narrations ("... TO BROOKFIELD ACADEMY FEES"). */
  schoolName: string;
  nonFeeWords: string[];
  duplicateWindowMinutes: number;
  minInstalmentKobo: Kobo;
};

export type ReconcileInput = {
  classes: EngineClass[];
  families: EngineFamily[];
  students: EngineStudent[];
  aliases: EngineAlias[];
  /** Credits to decide. */
  credits: EngineCredit[];
  /** Credits already decided (earlier runs, people's decisions): used only to spot duplicates. */
  earlierCredits: EngineCredit[];
  settings: EngineSettings;
};

// ─── Output ──────────────────────────────────────────────────────────────────

/** Any hard flag blocks auto-crediting whatever the identity and amount say. */
export type HardFlag =
  'POSSIBLE_DUPLICATE' | 'NON_FEE_NARRATION' | 'COMPANY_PAYER_NO_CHILD' | 'CASH_DEPOSIT_CLASS_ONLY';
export type SoftFlag =
  | 'WEAK_IDENTITY'
  | 'AMBIGUOUS_FAMILY'
  | 'NO_IDENTITY'
  | 'SIBLING_AMOUNT_MISMATCH'
  | 'WHICH_CHILD'
  | 'OVERPAYMENT'
  | 'AMOUNT_FITS_NOBODY';
export type Flag = HardFlag | SoftFlag;

export type Method = 'DIRECT' | 'INSTALMENT' | 'SIBLING';

/** Why the engine decided what it did, as codes + parameters. Sentences come from explain.ts. */
export type Reason =
  | { code: 'STUDENT_ID'; studentId: string }
  | { code: 'REMEMBERED_PAYER'; familyId: string; studentId: string | null; text: string }
  | { code: 'NAME_IN_NARRATION'; studentId: string; how: 'EXACT' | 'NICKNAME' | 'CLOSE' }
  | { code: 'SENDER_IS_GUARDIAN'; familyId: string; guardianName: string }
  | { code: 'FIRST_NAME_ONLY'; studentIds: string[] }
  | { code: 'PARENT_OF_CHILD'; word: string; name: string }
  | { code: 'SURNAME_ONLY'; surname: string; familyIds: string[] }
  | { code: 'CLASS_IN_NARRATION'; classId: string }
  | { code: 'AMOUNT_IS_BALANCE'; studentId: string }
  | { code: 'AMOUNT_IS_FEE_WITHOUT_EXTRAS'; studentId: string; extrasKobo: Kobo }
  | { code: 'AMOUNT_IS_SIBLINGS_TOTAL'; studentIds: string[] }
  | { code: 'PART_PAYMENT'; studentId: string; balanceBeforeKobo: Kobo; balanceAfterKobo: Kobo }
  | { code: 'SIBLINGS_SHORT'; studentIds: string[]; shortByKobo: Kobo }
  | { code: 'AMOUNT_OVER_BALANCE'; studentId: string; balanceKobo: Kobo }
  | { code: 'DUPLICATE_OF'; creditId: string; minutesApart: number | null }
  | { code: 'NON_FEE_WORDS'; words: string[] }
  | { code: 'COMPANY_SENDER'; sender: string }
  | { code: 'CASH_WITH_CLASS_ONLY'; classId: string; fittingStudentIds: string[] };

export type Allocation = { studentId: string; amountKobo: Kobo };

/** What a person is likely to decide; never applied automatically. */
export type Suggestion = {
  action: 'APPLY' | 'NOT_A_FEE' | 'DUPLICATE';
  studentIds: string[];
  /** A proposed split, when the engine can propose one. Always sums to the credit's amount. */
  allocations: Allocation[];
  duplicateOf: string | null;
};

export type Outcome = {
  creditId: string;
  status: 'AUTO_MATCHED' | 'NEEDS_CONFIRMATION';
  method: Method | null;
  /** Matched through a remembered payer. */
  viaRule: boolean;
  /** 0–100. Shown to people only as words (see confidenceWord). */
  confidence: number;
  reasons: Reason[];
  flags: Flag[];
  /** Empty unless AUTO_MATCHED. Sums exactly to the credit's amount. */
  allocations: Allocation[];
  suggestion: Suggestion | null;
};

export type ReconcileResult = { engineVersion: string; outcomes: Outcome[] };
