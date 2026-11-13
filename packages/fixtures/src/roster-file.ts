import type { BrookfieldFixture } from './brookfield';

/** Brookfield's student list in the shape a school would send it, for the roster import (PLAN.md §5). */
export function rosterToCsv(fx: BrookfieldFixture): string {
  const classByRef = new Map(fx.classes.map((c) => [c.ref, c]));
  const familyByRef = new Map(fx.families.map((f) => [f.ref, f]));
  const header =
    'Student ID,First Name,Middle Name,Surname,Class,Family Code,Parent/Guardian 1,Phone 1,Parent/Guardian 2,Phone 2,Bus,Feeding,Arrears';
  const phone = (e164?: string) => (e164 ? `0${e164.slice(4)}` : '');
  // Integer kobo -> "45000.00" without floating point.
  const naira = (kobo: number) =>
    `${Math.floor(kobo / 100)}.${String(kobo % 100).padStart(2, '0')}`;
  const rows = fx.students.map((s) => {
    const guardians = fx.guardians.filter((g) => g.familyRef === s.familyRef);
    return [
      s.externalId,
      s.firstName,
      s.middleName ?? '',
      s.lastName,
      classByRef.get(s.classRef)!.name,
      familyByRef.get(s.familyRef)!.code,
      guardians[0]?.fullName ?? '',
      phone(guardians[0]?.phone),
      guardians[1]?.fullName ?? '',
      phone(guardians[1]?.phone),
      s.feeItemRefs.includes('BUS') ? 'Yes' : 'No',
      s.feeItemRefs.includes('FEEDING') ? 'Yes' : 'No',
      s.openingBalanceKobo > 0 ? naira(s.openingBalanceKobo) : '',
    ].join(',');
  });
  return [header, ...rows].join('\r\n') + '\r\n';
}
