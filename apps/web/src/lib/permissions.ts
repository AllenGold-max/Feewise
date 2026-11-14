import type { AnyRole, Me } from '@feewise/shared';

// What each role may do (PLAN.md §9). The API enforces this; the screens use it to hide what someone can't do.

export type Abilities = {
  decide: boolean;
  upload: boolean;
  recordManualPayments: boolean;
  runMatching: boolean;
  managePeople: boolean;
  viewAudit: boolean;
  requestDelete: boolean;
  confirmDelete: boolean;
  /** Importing the student list (onboarding a school). */
  onboard: boolean;
  /** Full parents' phone numbers (the who-owes spreadsheet, reminders): school staff only, never operators. */
  fullPhones: boolean;
  /** Approving and removing Feewise operators' access. */
  decideOperators: boolean;
  /** Term dates, classes, fees, extras, and starting the next term. */
  setup: boolean;
  /** Moving a student to another class, or marking them as left. */
  changeStudents: boolean;
};

export function abilitiesFor(role: AnyRole | null): Abilities {
  return {
    decide: role === 'OPERATOR' || role === 'BURSAR',
    upload: role === 'OPERATOR' || role === 'BURSAR',
    recordManualPayments: role === 'BURSAR' || role === 'PROPRIETOR',
    runMatching: role === 'OPERATOR',
    managePeople: role === 'OPERATOR' || role === 'PROPRIETOR',
    viewAudit: role === 'OPERATOR' || role === 'PROPRIETOR',
    requestDelete: role === 'PROPRIETOR',
    confirmDelete: role === 'OPERATOR',
    onboard: role === 'OPERATOR',
    fullPhones: role === 'PROPRIETOR' || role === 'BURSAR',
    decideOperators: role === 'PROPRIETOR',
    setup: role === 'OPERATOR' || role === 'PROPRIETOR',
    changeStudents: role !== null,
  };
}

export const roleInSchool = (me: Me | undefined, slug: string): AnyRole | null =>
  me?.schools.find((s) => s.slug === slug)?.role ?? null;

export const ROLE_WORD: Record<AnyRole, string> = {
  OPERATOR: 'Feewise operator',
  PROPRIETOR: 'Proprietor',
  BURSAR: 'Bursar',
};
