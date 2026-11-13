import { z } from 'zod';
import type { LocalDate } from '../dates';
import type { Kobo } from '../money';

// Statement import: the column mapping the bursar confirms, and the shapes the import screens use.

export const DATE_FORMATS = [
  'DD-MMM-YYYY',
  'DD/MM/YYYY',
  'MM/DD/YYYY',
  'YYYY-MM-DD',
  'DD-MM-YYYY',
  'DD.MM.YYYY',
] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

const column = z.number().int().min(0).max(199);

export const statementMappingSchema = z.object({
  headerRowIndex: z.number().int().min(0).max(29),
  date: column,
  valueDate: column.nullable(),
  narration: column,
  amounts: z.discriminatedUnion('style', [
    /** Separate credit and debit columns. */
    z.object({ style: z.literal('SPLIT'), credit: column, debit: column.nullable() }),
    /** One amount column; negative means money out. */
    z.object({ style: z.literal('SIGNED'), amount: column }),
    /** An amount column plus a column saying CR or DR. */
    z.object({
      style: z.literal('TYPE'),
      amount: column,
      type: column,
      creditMarkers: z.array(z.string().trim().min(1).max(20)).min(1).max(10),
    }),
  ]),
  sender: column.nullable(),
  reference: column.nullable(),
  balance: column.nullable(),
  dateFormat: z.enum(DATE_FORMATS),
});
export type StatementMapping = z.infer<typeof statementMappingSchema>;

export const confirmStatementImportSchema = z.object({
  mapping: statementMappingSchema,
  bankName: z.string().trim().min(2).max(60),
  /** Save this mapping for the next statement with the same layout. */
  remember: z.boolean(),
});
export type ConfirmStatementImport = z.infer<typeof confirmStatementImportSchema>;

export const previewStatementImportSchema = z.object({ mapping: statementMappingSchema });

export const importIdSchema = z.string().uuid();

export const transferListQuerySchema = z.object({
  importId: z.string().uuid().optional(),
  /** TO_CONFIRM: waiting for a person. MATCHED: applied to students. */
  status: z.enum(['ALL', 'TO_CONFIRM', 'MATCHED']).default('ALL'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
export const transferIdSchema = z.string().uuid();
export const runMatchingSchema = z.object({ fromScratch: z.boolean().default(false) });
export type TransferListQuery = z.infer<typeof transferListQuerySchema>;

export type SkipReason =
  'NO_DATE' | 'BAD_DATE' | 'NO_AMOUNT' | 'BAD_AMOUNT' | 'BOTH_AMOUNTS' | 'BAD_TYPE';

export type SkippedRows = { reason: SkipReason; count: number; rowNumbers: number[] };

export type ImportStatus =
  'UPLOADED' | 'NEEDS_MAPPING' | 'QUEUED' | 'PROCESSING' | 'DONE' | 'FAILED';

export type ImportSummary = {
  id: string;
  status: ImportStatus;
  bankName: string | null;
  uploadedAt: string;
  finishedAt: string | null;
  periodStart: LocalDate | null;
  periodEnd: LocalDate | null;
  creditsCount: number;
  debitsSkipped: number;
  duplicatesSkipped: number;
  skippedRows: SkippedRows[];
  /** A code the UI turns into a sentence, e.g. NO_HEADER, NO_CREDITS. */
  errorCode: string | null;
};

export type ColumnInfo = { index: number; label: string; samples: string[] };

export type ImportDetail = ImportSummary & {
  columns: ColumnInfo[];
  headerRowIndex: number | null;
  suggestedMapping: StatementMapping | null;
  /** REMEMBERED: saved for this layout before. GUESSED: from the column names. NONE: we couldn't tell. */
  mappingSource: 'REMEMBERED' | 'GUESSED' | 'NONE';
  suggestedBankName: string | null;
};

export type PreviewRow = {
  rowNumber: number;
  date: LocalDate | null;
  time: string | null;
  direction: 'IN' | 'OUT' | null;
  amountKobo: Kobo | null;
  narration: string;
  sender: string | null;
  problem: SkipReason | null;
};

export type ImportPreview = {
  rows: PreviewRow[];
  creditCount: number;
  creditTotalKobo: Kobo;
  debitCount: number;
  skipped: SkippedRows[];
  periodStart: LocalDate | null;
  periodEnd: LocalDate | null;
  /** True when the dates could be day/month or month/day; the UI asks the bursar to check. */
  dateAmbiguous: boolean;
};

/** NOT_CHECKED: imported but matching hasn't run on it yet. */
export type TransferStatus = 'MATCHED' | 'TO_CONFIRM' | 'NOT_A_FEE' | 'DUPLICATE' | 'NOT_CHECKED';

export type AppliedTo = {
  studentId: string;
  name: string;
  className: string | null;
  amountKobo: Kobo;
};

export type TransferRow = {
  id: string;
  valueDate: LocalDate;
  postedAt: string | null;
  amountKobo: Kobo;
  narration: string;
  senderName: string | null;
  reference: string | null;
  channel: 'TRANSFER' | 'CASH' | 'POS' | 'OTHER';
  status: TransferStatus;
  method: 'DIRECT' | 'INSTALMENT' | 'SIBLING' | null;
  /** True when a remembered payer did the matching. */
  viaRememberedPayer: boolean;
  /** A cash or POS payment someone recorded by hand: it never came from a statement. */
  recordedByHand: boolean;
  /** "Very likely", "Possible" or "Unclear". */
  confidenceWord: string | null;
  appliedTo: AppliedTo[];
  /** For transfers to confirm: what the person should check, in a sentence. */
  whatToCheck: string | null;
};

export type TransferList = {
  items: TransferRow[];
  total: number;
  page: number;
  pageSize: number;
  totalKobo: Kobo;
  /** Across the whole term, whatever the filter. */
  counts: { matched: number; toConfirm: number; notChecked: number };
};

export type TransferDetail = TransferRow & {
  /** Why the engine decided what it did, as sentences. */
  reasons: string[];
  suggestion: {
    action: 'APPLY' | 'NOT_A_FEE' | 'DUPLICATE';
    students: Array<{
      studentId: string;
      name: string;
      className: string | null;
      balanceKobo: Kobo;
    }>;
    split: AppliedTo[];
    duplicateOfId: string | null;
  } | null;
  engineVersion: string | null;
  decidedAt: string | null;
  /** True when a person made the decision (it can be undone). */
  decidedByPerson: boolean;
  /** The earlier payment this may duplicate, so the screen can show it side by side. */
  duplicateOf: {
    id: string;
    valueDate: LocalDate;
    postedAt: string | null;
    amountKobo: Kobo;
    narration: string;
  } | null;
};

export type MatchRunSummary = {
  id: string;
  status: 'RUNNING' | 'DONE' | 'FAILED';
  startedAt: string;
  finishedAt: string | null;
  credits: number;
  matched: number;
  toConfirm: number;
};
