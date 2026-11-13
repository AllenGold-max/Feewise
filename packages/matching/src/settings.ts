/**
 * Words that mean a payment is for something other than school fees. Each school's list starts from this and can
 * change it; a school that bills bus or feeding as fee items must not have BUS or FEEDING here (PLAN.md §2.4).
 * Plurals match automatically (BOOK/BOOKS, TEXTBOOK/TEXTBOOKS).
 */
export const DEFAULT_NON_FEE_WORDS: readonly string[] = [
  'UNIFORM',
  'BOOKS',
  'TEXTBOOK',
  'EXCURSION',
  'PTA',
  'SPORTSWEAR',
  'CARDIGAN',
  'GRADUATION',
];
