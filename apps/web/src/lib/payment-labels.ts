import type { TransferRow, TransferStatus } from '@feewise/shared';

export const STATUS_WORD: Record<TransferStatus, string> = {
  MATCHED: 'Matched',
  TO_CONFIRM: 'To confirm',
  NOT_A_FEE: 'Not a fee',
  DUPLICATE: 'Duplicate',
  NOT_CHECKED: 'Not checked yet',
};

export const STATUS_STYLE: Record<TransferStatus, string> = {
  MATCHED: 'bg-fw-ok-bg text-fw-ok',
  TO_CONFIRM: 'bg-fw-amber-bg text-fw-amber-text',
  NOT_A_FEE: 'bg-fw-cream text-fw-muted',
  DUPLICATE: 'bg-fw-cream text-fw-muted',
  NOT_CHECKED: 'bg-fw-cream text-fw-muted',
};

const METHOD_WORD: Record<NonNullable<TransferRow['method']>, string> = {
  DIRECT: 'Full payment',
  INSTALMENT: 'Part payment',
  SIBLING: 'Shared between children',
};

/** "Full payment for Chioma Okafor", "Shared between children: Tolu Ani and Dapo Ani". */
export function appliedSentence(
  t: Pick<TransferRow, 'method' | 'appliedTo' | 'viaRememberedPayer'>,
): string {
  if (t.appliedTo.length === 0) return '';
  const names = t.appliedTo.map((a) => a.name);
  const list =
    names.length === 1
      ? names[0]!
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const how = t.method ? METHOD_WORD[t.method] : 'Applied';
  const sentence = t.method === 'SIBLING' ? `${how}: ${list}` : `${how} for ${list}`;
  return t.viaRememberedPayer ? `${sentence} (remembered payer)` : sentence;
}
