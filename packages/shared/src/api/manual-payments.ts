import { z } from 'zod';
import { isLocalDate, type LocalDate } from '../dates';
import type { Kobo } from '../money';

// Cash and POS payments recorded by hand (PLAN.md §11 Phase 10): money a school takes that never reaches the
// bank statement, or that the bursar knows belongs to a child already.

const localDate = z
  .string()
  .refine(isLocalDate, 'Use a date like 2026-10-27') as unknown as z.ZodType<LocalDate>;

/** Whole kobo, above zero, below a billion naira. */
const amountKobo = z.number().int().min(1, 'Enter an amount above zero').max(1_000_000_000_00) as unknown as z.ZodType<Kobo>;

export const MANUAL_CHANNELS = ['CASH', 'POS', 'OTHER'] as const;
export type ManualChannel = (typeof MANUAL_CHANNELS)[number];

export const recordPaymentSchema = z
  .object({
    channel: z.enum(MANUAL_CHANNELS),
    /** The day the school received it. */
    receivedOn: localDate,
    /** Who paid, as the school knows them ("Mrs Okafor"). Optional. */
    payerName: z.string().trim().max(120).optional(),
    /** A receipt or POS slip number. Optional. */
    reference: z.string().trim().max(60).optional(),
    /** One entry per child it's for; a payment for brothers and sisters has several. */
    allocations: z
      .array(z.object({ studentId: z.string().uuid(), amountKobo }))
      .min(1, 'Choose who the payment is for')
      .max(20),
  })
  .superRefine((p, ctx) => {
    const ids = p.allocations.map((a) => a.studentId);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', path: ['allocations'], message: 'Each child can be listed only once' });
    }
  });
export type RecordPayment = z.infer<typeof recordPaymentSchema>;

export type RecordedPayment = { transferId: string };
