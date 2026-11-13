import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';

/** Validates request input with a zod schema from packages/shared. The message never echoes what was sent. */
export function parseInput<S extends z.ZodTypeAny>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestException("Some of the details sent weren't valid.");
  return result.data;
}
