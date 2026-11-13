import { z } from 'zod';
import { isLocalDate, type LocalDate } from '../dates';
import type { Kobo } from '../money';
import type { TransferStatus } from './statements';

// The Fee Reconciliation Report (PLAN.md §8): one snapshot holds every figure, so a report regenerates identically.

const localDate = z
  .string()
  .refine(isLocalDate, 'Expected a date like 2026-09-30') as unknown as z.ZodType<LocalDate>;

export const generateReportSchema = z.object({
  /** Defaults to the end of the latest statement, or today. */
  asOf: localDate.optional(),
  /** Defaults to 14 days after the as-of date. */
  nextReportOn: localDate.optional(),
});
export type GenerateReport = z.infer<typeof generateReportSchema>;
export const reportIdSchema = z.string().uuid();

export const DEFAULT_REMINDER_TEMPLATE =
  'Good afternoon {parentName}. This is a gentle reminder from {schoolName} that {childrenNames} school fees for ' +
  '{termName} have a balance of {balance}. If you have already paid, please send us the receipt and we’ll update our records. Thank you.';

/** The parts of `School.settings` that reminders use. Anything missing or malformed falls back to the defaults. */
export const reminderSettingsSchema = z.object({
  reminderTemplate: z
    .string()
    .min(1)
    .catch(DEFAULT_REMINDER_TEMPLATE)
    .default(DEFAULT_REMINDER_TEMPLATE),
  paymentDetails: z
    .object({ accountName: z.string(), bankName: z.string(), accountNumber: z.string() })
    .nullable()
    .catch(null)
    .default(null),
});
export type ReminderSettings = z.infer<typeof reminderSettingsSchema>;

export type ClassCollection = {
  classId: string;
  name: string;
  expectedKobo: Kobo;
  collectedKobo: Kobo;
  owedKobo: Kobo;
  collectedBps: number;
  /** The two classes owing the most are highlighted in the chart. */
  highlight: boolean;
};

export type DebtorRow = {
  studentId: string;
  familyId: string;
  name: string;
  className: string;
  classSortOrder: number;
  expectedKobo: Kobo;
  paidKobo: Kobo;
  balanceKobo: Kobo;
  lastPaymentOn: LocalDate | null;
  /** "0803 *** 4417": the PDF and screens never show full numbers. */
  phoneMasked: string | null;
  note: string | null;
};

export type ToConfirmRow = {
  transferId: string;
  valueDate: LocalDate;
  postedAt: string | null;
  amountKobo: Kobo;
  narration: string;
  sender: string | null;
  likelyMatch: string | null;
  whatToCheck: string;
};

export type ReportSnapshot = {
  schoolName: string;
  termLabel: string;
  asOf: LocalDate;
  statementPeriod: { start: LocalDate; end: LocalDate } | null;
  /** "Brookfield Academy has collected 71% of this term's fees. ₦13.4m is still owed." */
  headline: string;
  summary: {
    expectedKobo: Kobo;
    studentCount: number;
    collectedKobo: Kobo;
    collectedBps: number;
    owedKobo: Kobo;
    owingCount: number;
    paidInFullCount: number;
    partPaidCount: number;
    notPaidCount: number;
    toConfirmCount: number;
    toConfirmKobo: Kobo;
    /** How much confirming the open transfers could take off the amount owed (leaving out likely non-fees and duplicates). */
    couldReduceOwedKobo: Kobo;
  };
  byClass: ClassCollection[];
  debtors: DebtorRow[];
  toConfirm: ToConfirmRow[];
  matching: {
    credits: number;
    matched: number;
    matchedBps: number;
    direct: number;
    instalment: number;
    sibling: number;
    waiting: number;
    notFeeOrDuplicate: number;
    viaRememberedPayer: number;
    /** Cash and POS payments recorded by hand (included in `matched`). */
    recordedByHand: number;
  };
  nextSteps: { toConfirmCount: number; familiesToRemind: number; nextReportOn: LocalDate };
};

export type ReportListItem = {
  id: string;
  status: 'QUEUED' | 'GENERATING' | 'READY' | 'FAILED';
  asOf: LocalDate;
  nextReportOn: LocalDate;
  createdAt: string;
  headline: string | null;
  hasPdf: boolean;
  hasXlsx: boolean;
};

export type ReportDetail = ReportListItem & { snapshot: ReportSnapshot | null };

export type DebtorList = {
  asOf: LocalDate;
  termLabel: string;
  totalOwedKobo: Kobo;
  items: DebtorRow[];
};

export type Reminder = {
  familyId: string;
  parentName: string;
  phoneMasked: string | null;
  /** wa.me link with the message filled in; null when there's no usable number. */
  whatsappUrl: string | null;
  message: string;
  balanceKobo: Kobo;
  children: string[];
};

export type ReportCredit = {
  status: TransferStatus;
  method: 'DIRECT' | 'INSTALMENT' | 'SIBLING' | null;
  viaRememberedPayer: boolean;
  recordedByHand: boolean;
  amountKobo: Kobo;
};
