import { z } from 'zod';
import { isLocalDate, type LocalDate } from '../dates';
import type { Kobo } from '../money';
import { MIN_PASSWORD_LENGTH } from './auth';
import { schoolSlugSchema } from './roster';
import type { ColumnInfo, ImportStatus } from './statements';

// Onboarding a school (PLAN.md §5, §11 Phase 7): an operator creates the school, then imports its student list.

const localDate = z
  .string()
  .refine(isLocalDate, 'Use a date like 2026-09-07') as unknown as z.ZodType<LocalDate>;
const kobo = z.number().int().min(0).max(1_000_000_000_00) as unknown as z.ZodType<Kobo>;
const column = z.number().int().min(0).max(199);

// ─── A new school ───

export const classCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{1,12}$/, 'Use up to 12 letters and numbers, like JSS1');

export const createSchoolSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter the school’s name').max(120),
    slug: schoolSlugSchema,
    term: z
      .object({
        session: z
          .string()
          .trim()
          .regex(/^\d{4}\/\d{4}$/, 'Write the session like 2026/2027'),
        name: z.enum(['FIRST', 'SECOND', 'THIRD']),
        startsOn: localDate,
        endsOn: localDate,
      })
      .refine((t) => t.endsOn > t.startsOn, {
        message: 'The term must end after it starts',
        path: ['endsOn'],
      }),
    classes: z
      .array(
        z.object({
          name: z.string().trim().min(1, 'Name every class').max(40),
          code: classCodeSchema,
          feeKobo: kobo,
        }),
      )
      .min(1, 'Add at least one class')
      .max(40),
    /** Optional extras (bus, feeding, ...), offered to every class; the student list says who takes them. */
    feeItems: z
      .array(z.object({ name: z.string().trim().min(1).max(40), amountKobo: kobo }))
      .max(20)
      .default([]),
    payment: z
      .object({
        accountName: z.string().trim().min(2).max(120),
        bankName: z.string().trim().min(2).max(60),
        accountNumber: z
          .string()
          .trim()
          .regex(/^\d{10}$/, 'Account numbers have 10 digits'),
      })
      .nullable()
      .default(null),
    proprietorEmail: z.string().trim().toLowerCase().email('Enter the proprietor’s email').max(254),
  })
  .superRefine((s, ctx) => {
    const dupes = (values: string[]) =>
      values.filter((v, i) => values.indexOf(v) !== i).map((v) => v.toLowerCase());
    for (const code of dupes(s.classes.map((c) => c.code)))
      ctx.addIssue({
        code: 'custom',
        path: ['classes'],
        message: `Two classes use the code ${code}`,
      });
    for (const name of dupes(s.classes.map((c) => c.name.toLowerCase())))
      ctx.addIssue({
        code: 'custom',
        path: ['classes'],
        message: `Two classes are called ${name}`,
      });
    for (const name of dupes(s.feeItems.map((f) => f.name.toLowerCase())))
      ctx.addIssue({
        code: 'custom',
        path: ['feeItems'],
        message: `Two extras are called ${name}`,
      });
  });
export type CreateSchool = z.infer<typeof createSchoolSchema>;
export type CreatedSchool = { slug: string; name: string; inviteUrl: string };

/** "Greenfield College, Lekki" -> "greenfield-college-lekki". */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
}

// ─── Changing a password ───

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password').max(200),
  newPassword: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`)
    .max(200),
});
export type ChangePassword = z.infer<typeof changePasswordSchema>;

// ─── The student list (roster) ───

export const rosterMappingSchema = z
  .object({
    headerRowIndex: z.number().int().min(0).max(29),
    /** Names in separate columns, or one column with the whole name. */
    nameMode: z.enum(['SEPARATE', 'FULL']),
    firstName: column.nullable(),
    middleName: column.nullable(),
    lastName: column.nullable(),
    fullName: column.nullable(),
    /** For a whole-name column: "Chioma Okafor" (FIRST_LAST) or "Okafor Chioma" (LAST_FIRST). */
    nameOrder: z.enum(['FIRST_LAST', 'LAST_FIRST']),
    className: column,
    studentId: column.nullable(),
    familyCode: column.nullable(),
    guardian1Name: column.nullable(),
    guardian1Phone: column.nullable(),
    guardian2Name: column.nullable(),
    guardian2Phone: column.nullable(),
    /** Money owed from last term. */
    openingBalance: column.nullable(),
    /** Yes/no columns for the school's extras. */
    feeItems: z
      .array(z.object({ feeItemId: z.string().uuid(), column }))
      .max(20)
      .default([]),
  })
  .superRefine((m, ctx) => {
    if (m.nameMode === 'SEPARATE' && (m.firstName === null || m.lastName === null))
      ctx.addIssue({
        code: 'custom',
        path: ['firstName'],
        message: 'Choose the first name and surname columns',
      });
    if (m.nameMode === 'FULL' && m.fullName === null)
      ctx.addIssue({ code: 'custom', path: ['fullName'], message: 'Choose the name column' });
  });
export type RosterMapping = z.infer<typeof rosterMappingSchema>;

export const previewRosterImportSchema = z.object({
  mapping: rosterMappingSchema,
  groupByPhone: z.boolean().default(true),
});
export const confirmRosterImportSchema = z.object({
  mapping: rosterMappingSchema,
  /** Without a family-code column, children who share a parent's phone become one family. */
  groupByPhone: z.boolean().default(true),
  remember: z.boolean().default(true),
});
export type ConfirmRosterImport = z.infer<typeof confirmRosterImportSchema>;

export type RosterSkipReason =
  'NO_NAME' | 'NO_CLASS' | 'UNKNOWN_CLASS' | 'DUPLICATE_ID' | 'BAD_BALANCE';
export type RosterSkippedRows = { reason: RosterSkipReason; count: number; rowNumbers: number[] };

export type RosterImportSummary = {
  id: string;
  status: ImportStatus;
  uploadedAt: string;
  finishedAt: string | null;
  studentsCreated: number;
  studentsUpdated: number;
  familiesCreated: number;
  skippedRows: RosterSkippedRows[];
  errorCode: string | null;
};

export type RosterImportDetail = RosterImportSummary & {
  columns: ColumnInfo[];
  headerRowIndex: number | null;
  suggestedMapping: RosterMapping | null;
  mappingSource: 'REMEMBERED' | 'GUESSED' | 'NONE';
  classes: Array<{ name: string; code: string }>;
  feeItems: Array<{ id: string; name: string }>;
};

export type RosterPreviewRow = {
  rowNumber: number;
  firstName: string;
  middleName: string | null;
  lastName: string;
  className: string | null;
  guardians: Array<{ name: string | null; phoneMasked: string | null }>;
  openingBalanceKobo: Kobo;
  feeItems: string[];
  problem: RosterSkipReason | null;
};

export type RosterPreview = {
  rows: RosterPreviewRow[];
  studentCount: number;
  newStudents: number;
  existingStudents: number;
  familyCount: number;
  /** Families with more than one child: by family code, or by a shared parent's phone. */
  siblingFamilies: number;
  siblingsBy: 'FAMILY_CODE' | 'PHONE';
  unknownClasses: Array<{ text: string; rows: number }>;
  /** Numbers that aren't usable phone numbers; the student is imported without them. */
  badPhones: number;
  skipped: RosterSkippedRows[];
};
