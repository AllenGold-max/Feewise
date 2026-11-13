import { z } from 'zod';
import { isLocalDate, type LocalDate } from '../dates';
import type { Kobo } from '../money';
import { classCodeSchema } from './onboarding';

// Running the school year (PLAN.md §11 Phase 9): term dates, classes and fees, extras, and starting the next term.

const localDate = z
  .string()
  .refine(isLocalDate, 'Use a date like 2027-01-11') as unknown as z.ZodType<LocalDate>;
const kobo = z.number().int().min(0).max(1_000_000_000_00) as unknown as z.ZodType<Kobo>;
const id = z.string().uuid();

const dates = z
  .object({ startsOn: localDate, endsOn: localDate })
  .refine((t) => t.endsOn > t.startsOn, {
    message: 'The term must end after it starts',
    path: ['endsOn'],
  });

export const termDatesSchema = dates;
export type TermDates = z.infer<typeof termDatesSchema>;

export const addClassSchema = z.object({
  name: z.string().trim().min(1, 'Name the class').max(40),
  code: classCodeSchema,
  feeKobo: kobo,
});
export const updateClassSchema = addClassSchema.partial();
export const reorderClassesSchema = z.object({ classIds: z.array(id).min(1).max(60) });

export const feeItemSchema = z.object({
  name: z.string().trim().min(1, 'Name the extra').max(40),
  amountKobo: kobo,
  classIds: z.array(id).min(1, 'Choose at least one class').max(60),
});
export const updateFeeItemSchema = feeItemSchema.partial();

export const promotionSchema = z.object({ fromClassId: id, toClassId: id.nullable() });
export const nextTermSchema = z.intersection(
  dates,
  z.object({
    promotions: z.array(promotionSchema).max(60).default([]),
    /** Carry balances forward even though some transfers are still waiting to be confirmed. */
    carryAnyway: z.boolean().default(false),
  }),
);
export type NextTermInput = z.infer<typeof nextTermSchema>;

export const moveStudentSchema = z.object({ classId: id });

export type SetupClass = {
  id: string;
  name: string;
  code: string;
  sortOrder: number;
  feeKobo: Kobo;
  studentCount: number;
};
export type SetupFeeItem = {
  id: string;
  name: string;
  amountKobo: Kobo;
  classIds: string[];
  studentCount: number;
};

export type SchoolSetup = {
  term: { id: string; label: string; startsOn: LocalDate; endsOn: LocalDate } | null;
  classes: SetupClass[];
  feeItems: SetupFeeItem[];
  /** The term that comes after this one, and where each class goes by default if it's a new session. */
  next: {
    label: string;
    newSession: boolean;
    promotions: Array<{ fromClassId: string; toClassId: string | null }>;
  } | null;
  toConfirmCount: number;
};

export type NextTermPreview = {
  label: string;
  newSession: boolean;
  continuing: number;
  leaving: number;
  notContinuing: number;
  arrearsKobo: Kobo;
  creditKobo: Kobo;
  toConfirmCount: number;
  byClass: Array<{ fromClass: string; toClass: string | null; students: number }>;
};
