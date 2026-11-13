/** Words parents use to refer to themselves by their child's name: "MUMMY TOBI", "IYA SEUN", "DADDY ADA". */
export const PARENT_WORDS = [
  'MUMMY',
  'MUMMIE',
  'MUMMI',
  'MUMSY',
  'MUM',
  'MOMMY',
  'MOM',
  'MAMA',
  'DADDY',
  'DADDI',
  'DAD',
  'PAPA',
  'IYA',
  'BABA',
];

const PARENT_OF = new RegExp(` (${PARENT_WORDS.join('|')}) ([A-Z]{2,})(?= )`, 'g');

/** "MUMMY TOBI" -> [{ word: 'MUMMY', name: 'TOBI' }]. Text is normalised first (uppercase, single spaces). */
export function parentOfPhrases(text: string): Array<{ word: string; name: string }> {
  const spaced = ` ${text
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()} `;
  return [...spaced.matchAll(PARENT_OF)].map((m) => ({ word: m[1]!, name: m[2]! }));
}
