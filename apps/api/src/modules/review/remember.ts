import { nameTokens, parentOfPhrases, readNarration, type Method } from '@feewise/matching';

export type AliasToSave = {
  kind: 'SENDER' | 'NARRATION_PHRASE';
  text: string;
  familyId: string;
  studentId: string | null;
};

/**
 * What to remember when a person confirms who a transfer was for: the sender's name (titles removed, as the engine
 * compares it) and any "Mummy Tobi"-style phrase. For one child the alias points at that child; for several children
 * of one family, at the family. Nothing is remembered across families, or for a sender that is only initials.
 */
export function aliasesToRemember(
  transfer: { narration: string; senderName: string | null },
  appliedTo: Array<{ studentId: string; familyId: string }>,
): AliasToSave[] {
  const families = new Set(appliedTo.map((a) => a.familyId));
  if (families.size !== 1) return [];
  const familyId = [...families][0]!;
  const studentId = appliedTo.length === 1 ? appliedTo[0]!.studentId : null;

  const aliases: AliasToSave[] = [];
  const read = readNarration(transfer.narration);
  const tokens = nameTokens(transfer.senderName ?? read.sender ?? '');
  if (tokens.filter((t) => t.length >= 2).length >= 2)
    aliases.push({ kind: 'SENDER', text: tokens.join(' '), familyId, studentId });

  // A parent-of phrase identifies the child itself, so it is only remembered for a single child.
  if (studentId) {
    for (const p of parentOfPhrases(read.rest))
      aliases.push({ kind: 'NARRATION_PHRASE', text: `${p.word} ${p.name}`, familyId, studentId });
  }
  return aliases;
}

/** How to label a payment a person applied, matching the engine's words. */
export function methodForDecision(
  parts: Array<{ amountKobo: number; expectedKobo: number; paidBeforeKobo: number }>,
): Method {
  if (parts.length > 1) return 'SIBLING';
  const [p] = parts;
  return p && p.paidBeforeKobo === 0 && p.amountKobo >= p.expectedKobo ? 'DIRECT' : 'INSTALMENT';
}
