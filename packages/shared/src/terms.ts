export type TermName = 'FIRST' | 'SECOND' | 'THIRD';

const TERM_WORDS: Record<TermName, string> = { FIRST: 'First', SECOND: 'Second', THIRD: 'Third' };

/** "First Term 2026/2027" */
export function termLabel(name: TermName, session: string): string {
  return `${TERM_WORDS[name]} Term ${session}`;
}
