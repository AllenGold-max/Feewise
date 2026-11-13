import { z } from 'zod';

// Decisions a person makes on a transfer to confirm (Phase 4). Shared by API and web.

const note = z.string().trim().max(200).optional();

export const reviewDecisionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('APPLY'),
    /** Student IDs (not enrolments) and the part of the payment for each. Must add up to the payment exactly. */
    allocations: z
      .array(
        z.object({
          studentId: z.string().uuid(),
          amountKobo: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
        }),
      )
      .min(1)
      .max(10),
    /** Remember this payer so the same sender (or "Mummy Tobi") matches automatically next time. */
    remember: z.boolean(),
    note,
  }),
  z.object({ action: z.literal('NOT_A_FEE'), note }),
  z.object({
    action: z.literal('DUPLICATE'),
    duplicateOfId: z.string().uuid().nullable().optional(),
    note,
  }),
]);
export type ReviewDecision = z.infer<typeof reviewDecisionSchema>;

export type DecisionResult = {
  transferId: string;
  status: 'CONFIRMED' | 'NOT_A_FEE' | 'DUPLICATE';
  /** What was remembered, in words, e.g. ["FOLASADE BAKARE", "MUMMY TOBI"]. */
  remembered: string[];
};
