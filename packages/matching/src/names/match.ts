import { isNickname } from './nicknames';

export type NameMatch = 'EXACT' | 'NICKNAME' | 'CLOSE';

const HONORIFICS = new Set([
  'MR',
  'MRS',
  'MS',
  'MISS',
  'MASTER',
  'DR',
  'CHIEF',
  'ENGR',
  'ENG',
  'ALHAJI',
  'ALHAJA',
  'ALH',
  'HAJIA',
  'MALLAM',
  'MAL',
  'PASTOR',
  'PST',
  'PROF',
  'BARR',
  'BARRISTER',
  'HON',
  'REV',
  'DEACON',
  'DCN',
  'DEACONESS',
  'LADY',
  'SIR',
  'MADAM',
  'ARC',
  'PRINCE',
  'PRINCESS',
  'OTUNBA',
  'HRH',
  'SURV',
  'PHARM',
  'APOSTLE',
  'EVANG',
  'COL',
  'CAPT',
  'MAJ',
  'GEN',
]);

// Prefixes that parents often drop: Oluwatobiloba -> Tobiloba, Chukwuemeka -> Emeka.
const DROPPABLE_PREFIXES = ['OLUWA', 'OLU', 'CHUKWU', 'CHI'];

const FUZZY_THRESHOLD = 0.92;
const MIN_PREFIX = 4;
const MIN_FUZZY = 5;

/** A person's name as matchable tokens: uppercase letters only, titles (Mrs, Chief, Engr, ...) removed. */
export function nameTokens(name: string): string[] {
  return name
    .toUpperCase()
    .replace(/[^A-Z]+/g, ' ')
    .split(' ')
    .filter((t) => t.length > 0 && !HONORIFICS.has(t));
}

/** Does a narration token refer to this first name? EXACT, NICKNAME (short form, prefix, known-as) or CLOSE (typo). */
export function matchFirstName(
  token: string,
  firstName: string,
  knownAs: readonly string[],
): NameMatch | null {
  const t = token.toUpperCase();
  const f = firstName.toUpperCase();
  if (t.length < 2) return null;
  if (t === f) return 'EXACT';
  if (knownAs.some((k) => k.toUpperCase() === t)) return 'NICKNAME';
  if (isNickname(t, f)) return 'NICKNAME';

  const strippedFirst = dropPrefix(f);
  const strippedToken = dropPrefix(t);
  if (strippedToken === strippedFirst && strippedToken.length >= 3) return 'NICKNAME';
  if (t.length >= MIN_PREFIX && (f.startsWith(t) || strippedFirst.startsWith(t))) return 'NICKNAME';
  if (t.length >= MIN_FUZZY && f.length >= MIN_FUZZY && jaroWinkler(t, f) >= FUZZY_THRESHOLD)
    return 'CLOSE';
  return null;
}

/**
 * Is this sender (as name tokens) the listed guardian? Every part of the guardian's name must appear, in any order,
 * allowing one spelling slip per part and one extra part in the sender (a middle name or initial).
 */
export function guardianMatches(senderTokens: readonly string[], guardianName: string): boolean {
  const wanted = nameTokens(guardianName);
  if (wanted.length === 0 || senderTokens.length === 0) return false;
  const used = new Set<number>();
  for (const part of wanted) {
    const index = senderTokens.findIndex((token, i) => !used.has(i) && sameName(token, part));
    if (index === -1) return false;
    used.add(index);
  }
  return senderTokens.length - used.size <= 1;
}

export function sameName(a: string, b: string): boolean {
  return (
    a === b ||
    (a.length >= MIN_FUZZY && b.length >= MIN_FUZZY && jaroWinkler(a, b) >= FUZZY_THRESHOLD)
  );
}

function dropPrefix(name: string): string {
  for (const prefix of DROPPABLE_PREFIXES) {
    if (name.startsWith(prefix) && name.length - prefix.length >= 3)
      return name.slice(prefix.length);
  }
  return name;
}

/** Jaro-Winkler similarity, 0..1. */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatched = new Array<boolean>(a.length).fill(false);
  const bMatched = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const from = Math.max(0, i - window);
    const to = Math.min(i + window + 1, b.length);
    for (let j = from; j < to; j++) {
      if (bMatched[j] || a[i] !== b[j]) continue;
      aMatched[i] = true;
      bMatched[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;
  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatched[i]) continue;
    while (!bMatched[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }
  const jaro =
    (matches / a.length + matches / b.length + (matches - transpositions / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < Math.min(4, a.length, b.length) && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}
