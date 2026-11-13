import { z } from 'zod';
import type { LocalDate } from '../dates';
import type { ExpectedBreakdown } from '../fees';
import type { Kobo } from '../money';
import type { TermName } from '../terms';

// Request schemas and response shapes for the read-only roster pages (Phase 1). Shared by API and web.
// Responses never include guardian phone numbers: those need audit logging first (PLAN.md §1).

export const schoolSlugSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(80);
export const studentIdSchema = z.string().uuid();

export const studentListQuerySchema = z.object({
  search: z.string().trim().max(60).optional(),
  class: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,10}$/)
    .optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
export type StudentListQuery = z.infer<typeof studentListQuerySchema>;

export type SchoolSummary = { slug: string; name: string };

export type TermSummary = {
  id: string;
  name: TermName;
  session: string;
  /** "First Term 2026/2027" */
  label: string;
  startsOn: LocalDate;
  endsOn: LocalDate;
};

export type SchoolOverview = {
  school: SchoolSummary;
  term: TermSummary | null;
  studentCount: number;
  classCount: number;
  familyCount: number;
  /** Families with two or more children at the school. */
  siblingFamilyCount: number;
  expectedKobo: Kobo;
  withArrearsCount: number;
  arrearsKobo: Kobo;
  withDiscountCount: number;
  /** Payments applied to students this term (auto-matched or confirmed). */
  collectedKobo: Kobo;
  /** Transfers waiting for a person. */
  toConfirmCount: number;
  /** Imported transfers matching hasn't looked at yet. */
  notCheckedCount: number;
  /** Feewise operators waiting for the proprietor to approve their access. */
  operatorRequests: number;
};

export type ClassFeeRow = {
  id: string;
  name: string;
  code: string;
  feeKobo: Kobo;
  studentCount: number;
  expectedKobo: Kobo;
};

export type FeeItemRow = {
  id: string;
  name: string;
  amountKobo: Kobo;
  classNames: string[];
  studentCount: number;
};

export type FeeSchedule = {
  term: TermSummary | null;
  classes: ClassFeeRow[];
  feeItems: FeeItemRow[];
};

export type StudentTag =
  | { kind: 'FEE_ITEM'; name: string }
  | {
      kind: 'DISCOUNT';
      reason: 'SCHOLARSHIP' | 'SIBLING' | 'STAFF' | 'OTHER';
      percentBps: number | null;
      amountKobo: Kobo | null;
    }
  | { kind: 'ARREARS'; amountKobo: Kobo };

export type StudentListItem = {
  id: string;
  fullName: string;
  knownAs: string[];
  externalId: string | null;
  classCode: string;
  className: string;
  siblingCount: number;
  expectedKobo: Kobo;
  paidKobo: Kobo;
  tags: StudentTag[];
};

export type StudentList = {
  term: TermSummary | null;
  items: StudentListItem[];
  total: number;
  page: number;
  pageSize: number;
};

export type StudentDetail = {
  id: string;
  fullName: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  knownAs: string[];
  externalId: string | null;
  status: 'ACTIVE' | 'WITHDRAWN' | 'GRADUATED';
  term: TermSummary;
  classCode: string;
  className: string;
  family: {
    displayName: string;
    code: string | null;
    guardians: Array<{ fullName: string; relationship: string | null }>;
  };
  siblings: Array<{ id: string; fullName: string; className: string | null }>;
  fees: ExpectedBreakdown & {
    feeItems: Array<{ name: string; amountKobo: Kobo }>;
    tags: StudentTag[];
  };
  /** Payments applied to this student this term, oldest first, with the balance after each. */
  payments: Array<{
    transferId: string;
    valueDate: LocalDate;
    appliedKobo: Kobo;
    transferAmountKobo: Kobo;
    method: 'DIRECT' | 'INSTALMENT' | 'SIBLING' | null;
    confirmedByPerson: boolean;
    balanceAfterKobo: Kobo;
  }>;
  paidKobo: Kobo;
  /** expected − paid. Negative when the student is in credit. */
  balanceKobo: Kobo;
};
