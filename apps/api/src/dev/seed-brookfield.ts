import { randomUUID } from 'node:crypto';
import { generateBrookfield, type BrookfieldFixture } from '@feewise/fixtures';
import { toDbDate, toDbKobo } from '@feewise/shared';
import type { PrismaClient } from '@prisma/client';
import { encryptField, hashForLookup } from '../core/crypto/field-cipher';

// Loads Brookfield Academy's roster and fee schedule (PLAN.md §7). Used by `pnpm db:seed` and the integration
// tests. Development data only: never import this from feature code.

export const BROOKFIELD_SETTINGS = {
  nonFeeWords: [
    'UNIFORM',
    'BOOKS',
    'TEXTBOOK',
    'EXCURSION',
    'PTA',
    'SPORTSWEAR',
    'CARDIGAN',
    'GRADUATION',
  ],
  duplicateWindowMinutes: 10,
  reminderTemplate:
    'Good afternoon {parentName}. This is a gentle reminder from {schoolName} that {childrenNames} school fees for ' +
    '{termName} have a balance of {balance}. You can pay to {accountName}, {bankName} {accountNumber}. If you have ' +
    "already paid, please send us the receipt and we'll update our records. Thank you.",
  paymentDetails: {
    accountName: 'Brookfield Academy',
    bankName: 'GTBank',
    accountNumber: '0123456789',
  },
};

export type SeedKeys = { fieldKey: Buffer; hashKey: Buffer };
export type SeedResult = {
  outcome: 'created' | 'recreated' | 'exists';
  schoolId: string;
  fixture: BrookfieldFixture;
};

export async function seedBrookfield(
  prisma: PrismaClient,
  keys: SeedKeys,
  options: { reset: boolean },
): Promise<SeedResult> {
  const fx = generateBrookfield();
  const existing = await prisma.school.findUnique({
    where: { slug: fx.school.slug },
    select: { id: true },
  });
  if (existing && !options.reset) return { outcome: 'exists', schoolId: existing.id, fixture: fx };

  const schoolId = randomUUID();
  await prisma.$transaction(
    async (tx) => {
      if (existing) await tx.school.delete({ where: { id: existing.id } });

      await tx.school.create({
        data: {
          id: schoolId,
          name: fx.school.name,
          slug: fx.school.slug,
          settings: BROOKFIELD_SETTINGS,
        },
      });

      const termId = randomUUID();
      await tx.term.create({
        data: {
          id: termId,
          schoolId,
          session: fx.term.session,
          name: fx.term.name,
          startsOn: toDbDate(fx.term.startsOn),
          endsOn: toDbDate(fx.term.endsOn),
        },
      });
      await tx.bankAccount.create({
        data: {
          schoolId,
          bankName: 'GTBank',
          accountNameMasked: 'BROOKFIELD ACADEMY',
          accountLast4: '6789',
        },
      });

      const ids = (rows: Array<{ ref: string }>) => new Map(rows.map((r) => [r.ref, randomUUID()]));
      const classId = ids(fx.classes);
      const feeItemId = ids(fx.feeItems);
      const familyId = ids(fx.families);
      const studentId = ids(fx.students);
      const enrolmentId = ids(fx.students);
      const id = (map: Map<string, string>, ref: string) => map.get(ref)!;

      await tx.schoolClass.createMany({
        data: fx.classes.map((c) => ({
          id: id(classId, c.ref),
          schoolId,
          name: c.name,
          code: c.code,
          aliases: c.aliases,
          sortOrder: c.sortOrder,
        })),
      });
      await tx.classFee.createMany({
        data: fx.classes.map((c) => ({
          schoolId,
          termId,
          classId: id(classId, c.ref),
          amountKobo: toDbKobo(c.feeKobo),
        })),
      });
      await tx.feeItem.createMany({
        data: fx.feeItems.map((i) => ({
          id: id(feeItemId, i.ref),
          schoolId,
          termId,
          name: i.name,
          amountKobo: toDbKobo(i.amountKobo),
        })),
      });
      await tx.feeItemClass.createMany({
        data: fx.feeItems.flatMap((i) =>
          i.classRefs.map((ref) => ({
            schoolId,
            feeItemId: id(feeItemId, i.ref),
            classId: id(classId, ref),
          })),
        ),
      });
      await tx.family.createMany({
        data: fx.families.map((f) => ({
          id: id(familyId, f.ref),
          schoolId,
          displayName: f.displayName,
          code: f.code,
        })),
      });
      await tx.guardian.createMany({
        data: fx.guardians.map((g) => ({
          schoolId,
          familyId: id(familyId, g.familyRef),
          fullName: g.fullName,
          relationship: g.relationship,
          phoneEncrypted: encryptField(g.phone, keys.fieldKey),
          phoneHash: hashForLookup(g.phone, keys.hashKey),
        })),
      });
      await tx.student.createMany({
        data: fx.students.map((s) => ({
          id: id(studentId, s.ref),
          schoolId,
          familyId: id(familyId, s.familyRef),
          firstName: s.firstName,
          middleName: s.middleName,
          lastName: s.lastName,
          knownAs: s.knownAs,
          externalId: s.externalId,
        })),
      });
      await tx.enrolment.createMany({
        data: fx.students.map((s) => ({
          id: id(enrolmentId, s.ref),
          schoolId,
          studentId: id(studentId, s.ref),
          termId,
          classId: id(classId, s.classRef),
          openingBalanceKobo: toDbKobo(s.openingBalanceKobo),
        })),
      });
      await tx.enrolmentFeeItem.createMany({
        data: fx.students.flatMap((s) =>
          s.feeItemRefs.map((ref) => ({
            schoolId,
            enrolmentId: id(enrolmentId, s.ref),
            feeItemId: id(feeItemId, ref),
          })),
        ),
      });
      await tx.discount.createMany({
        data: fx.students.flatMap((s) =>
          s.discount
            ? [
                {
                  schoolId,
                  enrolmentId: id(enrolmentId, s.ref),
                  kind: 'PERCENT' as const,
                  percentBps: s.discount.percentBps,
                  reason: s.discount.reason,
                },
              ]
            : [],
        ),
      });
    },
    { timeout: 120_000 },
  );

  return { outcome: existing ? 'recreated' : 'created', schoolId, fixture: fx };
}
