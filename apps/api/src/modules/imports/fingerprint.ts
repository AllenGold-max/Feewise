import { createHash } from 'node:crypto';
import type { ParsedCredit } from './statement-mapping';

/**
 * One fingerprint per credit, unique per school in the database, so re-uploading a statement (or one that overlaps
 * the last) never imports a payment twice. Identical rows within one file stay distinct through their occurrence
 * number: two ₦170,000 cash deposits on the same day with no time or reference are two payments.
 */
export function fingerprintCredits(credits: readonly ParsedCredit[]): string[] {
  const occurrences = new Map<string, number>();
  return credits.map((c) => {
    const base = [
      c.valueDate,
      c.postedAt ?? '',
      c.amountKobo,
      c.narration.trim().replace(/\s+/g, ' ').toUpperCase(),
      (c.reference ?? '').trim().toUpperCase(),
    ].join('|');
    const n = occurrences.get(base) ?? 0;
    occurrences.set(base, n + 1);
    return createHash('sha256').update(`${base}|#${n}`).digest('hex').slice(0, 40);
  });
}
