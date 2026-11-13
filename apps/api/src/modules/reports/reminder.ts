import { formatNaira, maskPhone, type E164, type Kobo, type Reminder } from '@feewise/shared';

// The polite message a school copies into WhatsApp. Pure: the caller decrypts phones and passes them in.

export type ReminderGuardian = {
  fullName: string;
  relationship: string | null;
  phone: E164 | null;
};
export type ReminderFamily = {
  familyId: string;
  guardians: ReminderGuardian[];
  children: string[];
  balanceKobo: Kobo;
};
export type ReminderSchool = {
  template: string;
  schoolName: string;
  termName: string;
  /** Without payment details, {accountName} etc. are left empty, so the default template doesn't mention them. */
  payment: { accountName: string; bankName: string; accountNumber: string } | null;
};

export function parentNameFor(g: Pick<ReminderGuardian, 'fullName' | 'relationship'>): string {
  const parts = g.fullName.trim().split(/\s+/);
  const surname = parts.length > 1 ? parts[parts.length - 1] : null;
  const rel = g.relationship?.trim().toLowerCase();
  if (surname && rel === 'mother') return `Mrs ${surname}`;
  if (surname && rel === 'father') return `Mr ${surname}`;
  return parts.join(' ');
}

export function childrenPossessive(names: string[]): string {
  if (names.length === 0) return 'your child’s';
  const joined =
    names.length === 1
      ? names[0]!
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${joined}’s`;
}

export function renderReminder(school: ReminderSchool, family: ReminderFamily): Reminder {
  const guardian = family.guardians.find((g) => g.phone) ?? family.guardians[0] ?? null;
  const parentName = guardian ? parentNameFor(guardian) : 'Parent';
  const values: Record<string, string> = {
    parentName,
    schoolName: school.schoolName,
    childrenNames: childrenPossessive(family.children),
    termName: school.termName,
    balance: formatNaira(family.balanceKobo),
    accountName: school.payment?.accountName ?? '',
    bankName: school.payment?.bankName ?? '',
    accountNumber: school.payment?.accountNumber ?? '',
  };
  const message = school.template.replace(
    /\{(\w+)\}/g,
    (whole, key: string) => values[key] ?? whole,
  );
  const phone = guardian?.phone ?? null;
  return {
    familyId: family.familyId,
    parentName,
    phoneMasked: phone ? maskPhone(phone) : null,
    whatsappUrl: phone
      ? `https://wa.me/${phone.slice(1)}?text=${encodeURIComponent(message)}`
      : null,
    message,
    balanceKobo: family.balanceKobo,
    children: family.children,
  };
}
