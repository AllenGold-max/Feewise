import { formatNaira, type Kobo } from '@feewise/shared';
import type { Outcome, Reason } from './types';

// The one place reason codes become sentences (CLAUDE.md). Plain English, warm and calm, no jargon.

export type NameLookup = {
  student(id: string): string;
  className(id: string): string;
};

const naira = (kobo: Kobo) => formatNaira(kobo);
const title = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

/** "A", "A and B", "A, B and C" */
export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function confidenceWord(confidence: number): 'Very likely' | 'Possible' | 'Unclear' {
  return confidence >= 85 ? 'Very likely' : confidence >= 60 ? 'Possible' : 'Unclear';
}

export function reasonText(r: Reason, names: NameLookup): string {
  const s = (id: string) => names.student(id);
  switch (r.code) {
    case 'STUDENT_ID':
      return `The narration has ${s(r.studentId)}’s student ID.`;
    case 'REMEMBERED_PAYER':
      return r.studentId
        ? `“${title(r.text)}” was confirmed for ${s(r.studentId)} before.`
        : `“${title(r.text)}” was confirmed for this family before.`;
    case 'NAME_IN_NARRATION':
      return r.how === 'EXACT'
        ? `The narration names ${s(r.studentId)}.`
        : r.how === 'NICKNAME'
          ? `The narration names ${s(r.studentId)} by a short form of the name.`
          : `The narration names ${s(r.studentId)}, with a small spelling difference.`;
    case 'SENDER_IS_GUARDIAN':
      return `The sender, ${r.guardianName}, is a parent on record.`;
    case 'FIRST_NAME_ONLY':
      return `Only a first name is given, matching ${listNames(r.studentIds.map(s))}.`;
    case 'PARENT_OF_CHILD':
      return `It says “${title(r.word)} ${title(r.name)}”.`;
    case 'SURNAME_ONLY':
      return r.familyIds.length > 1
        ? `Only the surname ${title(r.surname)} is given, and ${r.familyIds.length} families share it.`
        : `Only the surname ${title(r.surname)} is given.`;
    case 'CLASS_IN_NARRATION':
      return `The narration mentions ${names.className(r.classId)}.`;
    case 'AMOUNT_IS_BALANCE':
      return `The amount is exactly what ${s(r.studentId)} owes.`;
    case 'AMOUNT_IS_FEE_WITHOUT_EXTRAS':
      return `The amount is ${s(r.studentId)}’s fees without the ${naira(r.extrasKobo)} for extras.`;
    case 'AMOUNT_IS_SIBLINGS_TOTAL':
      return `The amount is exactly what ${listNames(r.studentIds.map(s))} owe together.`;
    case 'PART_PAYMENT':
      return `A part payment for ${s(r.studentId)}: their balance goes from ${naira(r.balanceBeforeKobo)} to ${naira(r.balanceAfterKobo)}.`;
    case 'SIBLINGS_SHORT':
      return `${naira(r.shortByKobo)} short of what ${listNames(r.studentIds.map(s))} owe together.`;
    case 'AMOUNT_OVER_BALANCE':
      return `More than ${s(r.studentId)} owes (balance ${naira(r.balanceKobo)}).`;
    case 'DUPLICATE_OF':
      return r.minutesApart === null
        ? 'Same sender and amount as another payment on the same day.'
        : `Same sender and amount as a payment ${r.minutesApart} ${r.minutesApart === 1 ? 'minute' : 'minutes'} earlier.`;
    case 'NON_FEE_WORDS':
      return `The narration mentions ${listNames(r.words.map((w) => w.toLowerCase()))}.`;
    case 'COMPANY_SENDER':
      return `Sent by a company (${r.sender}).`;
    case 'CASH_WITH_CLASS_ONLY':
      return `A cash deposit with only a class (${names.className(r.classId)}).`;
  }
}

/** The plain-English "what to check" for a payment that needs a person. Empty when nothing needs checking. */
export function whatToCheck(o: Outcome, names: NameLookup): string {
  const flag = o.flags[0];
  if (!flag) return '';
  const find = <C extends Reason['code']>(code: C) =>
    o.reasons.find((r): r is Extract<Reason, { code: C }> => r.code === code);
  const suggested = listNames((o.suggestion?.studentIds ?? []).map(names.student));

  switch (flag) {
    case 'POSSIBLE_DUPLICATE': {
      const d = find('DUPLICATE_OF');
      const when =
        d?.minutesApart === null || d === undefined
          ? 'on the same day'
          : `${d.minutesApart} ${d.minutesApart === 1 ? 'minute' : 'minutes'} apart`;
      return `Same amount from the same sender ${when}. Check whether the parent paid twice.`;
    }
    case 'NON_FEE_NARRATION': {
      const words = find('NON_FEE_WORDS')?.words ?? [];
      return `Looks like payment for ${listNames(words.map((w) => w.toLowerCase())) || 'something else'}, not school fees.`;
    }
    case 'COMPANY_PAYER_NO_CHILD':
      return 'Paid by a company with no child named. Ask which child it’s for.';
    case 'CASH_DEPOSIT_CLASS_ONLY': {
      const c = find('CASH_WITH_CLASS_ONLY');
      const cls = c ? names.className(c.classId) : 'a class';
      return c && c.fittingStudentIds.length > 0
        ? `Cash deposit marked ${cls} only. These ${cls} children have a balance that fits: ${c.fittingStudentIds.map(names.student).join(', ')}.`
        : `Cash deposit marked ${cls} only. No ${cls} child has a balance that fits exactly.`;
    }
    case 'WEAK_IDENTITY': {
      const parent = find('PARENT_OF_CHILD');
      const check = suggested ? `Check it’s for ${suggested}.` : 'Check who it’s for.';
      if (parent)
        return `Says “${title(parent.word)} ${title(parent.name)}”, but the sender isn’t a parent on record. ${check}`;
      if (find('FIRST_NAME_ONLY'))
        return `Only a first name is given, and the sender isn’t a parent on record. ${check}`;
      const surname = find('SURNAME_ONLY');
      if (surname) return `Only the surname ${title(surname.surname)} is given. ${check}`;
      return `We aren’t sure who this is from. ${check}`;
    }
    case 'AMBIGUOUS_FAMILY': {
      const surname = find('SURNAME_ONLY');
      return surname && surname.familyIds.length > 1
        ? `Only the surname ${title(surname.surname)} is given, and ${surname.familyIds.length} families share it. Ask which child it’s for.`
        : 'This could be from more than one family. Ask which child it’s for.';
    }
    case 'NO_IDENTITY':
      return 'No child or parent we know is mentioned. Check who it’s from.';
    case 'SIBLING_AMOUNT_MISMATCH': {
      const short = find('SIBLINGS_SHORT');
      return short
        ? `For ${listNames(short.studentIds.map(names.student))}, but ${naira(short.shortByKobo)} short of their fees together. Check how to split it.`
        : `For ${suggested}, but more than their fees together. Check how to split it.`;
    }
    case 'WHICH_CHILD':
      return `From a parent of ${suggested || 'more than one child'}, but it doesn’t say which child. Ask which child it’s for.`;
    case 'OVERPAYMENT': {
      const over = find('AMOUNT_OVER_BALANCE');
      return over
        ? `More than ${names.student(over.studentId)} owes (balance ${naira(over.balanceKobo)}). Check whether part of it is for something else.`
        : 'More than is owed. Check whether part of it is for something else.';
    }
    case 'AMOUNT_FITS_NOBODY':
      return 'The amount doesn’t match what anyone owes. Check who it’s from.';
  }
}
