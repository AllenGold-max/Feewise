import { randomUUID } from 'node:crypto';
import { asLocalDate, toDbDate, toDbKobo, toKobo } from '@feewise/shared';
import type { PrismaClient } from '@prisma/client';
import { encryptField, hashForLookup } from '../core/crypto/field-cipher';
import type { SeedKeys } from './seed-brookfield';

// Riverside Montessori: a second, small made-up school, there to prove one school can't see another (PLAN.md §11,
// Phase 6). Hand-written and deterministic. Phones use the non-mobile 0800 range, so they can't reach anyone.

export const RIVERSIDE = { name: 'Riverside Montessori', slug: 'riverside-montessori' };

const CLASSES = [
  { code: 'TOD', name: 'Toddlers', feeNaira: 220_000 },
  { code: 'CASA1', name: 'Casa 1', feeNaira: 260_000 },
  { code: 'CASA2', name: 'Casa 2', feeNaira: 260_000 },
  { code: 'EL1', name: 'Elementary 1', feeNaira: 310_000 },
];

const FAMILIES: Array<{
  code: string;
  guardian: [string, 'Mother' | 'Father', string];
  children: Array<[string, string, string]>;
}> = [
  {
    code: 'RV001',
    guardian: ['Amina Garba', 'Mother', '+2348000100101'],
    children: [['Zainab', 'Garba', 'TOD']],
  },
  {
    code: 'RV002',
    guardian: ['Tunde Bakare', 'Father', '+2348000100102'],
    children: [
      ['Ayomide', 'Bakare', 'CASA1'],
      ['Feyi', 'Bakare', 'EL1'],
    ],
  },
  {
    code: 'RV003',
    guardian: ['Ngozi Nwosu', 'Mother', '+2348000100103'],
    children: [['Chisom', 'Nwosu', 'CASA2']],
  },
  {
    code: 'RV004',
    guardian: ['Ibrahim Lawal', 'Father', '+2348000100104'],
    children: [['Maryam', 'Lawal', 'EL1']],
  },
  {
    code: 'RV005',
    guardian: ['Kemi Ogunleye', 'Mother', '+2348000100105'],
    children: [
      ['Tife', 'Ogunleye', 'TOD'],
      ['Bolu', 'Ogunleye', 'CASA2'],
    ],
  },
  {
    code: 'RV006',
    guardian: ['Emeka Obi', 'Father', '+2348000100106'],
    children: [['Somto', 'Obi', 'CASA1']],
  },
  {
    code: 'RV007',
    guardian: ['Funmi Adeyemi', 'Mother', '+2348000100107'],
    children: [['Dara', 'Adeyemi', 'EL1']],
  },
  {
    code: 'RV008',
    guardian: ['Yusuf Danjuma', 'Father', '+2348000100108'],
    children: [['Hadiza', 'Danjuma', 'CASA1']],
  },
];

export async function seedRiverside(
  prisma: PrismaClient,
  keys: SeedKeys,
): Promise<{ outcome: 'created' | 'exists'; schoolId: string; students: number }> {
  const existing = await prisma.school.findUnique({
    where: { slug: RIVERSIDE.slug },
    select: { id: true },
  });
  if (existing) return { outcome: 'exists', schoolId: existing.id, students: 0 };

  const schoolId = randomUUID();
  const termId = randomUUID();
  const classIds = new Map(CLASSES.map((c) => [c.code, randomUUID()]));
  let students = 0;

  await prisma.$transaction(
    async (tx) => {
      await tx.school.create({
        data: {
          id: schoolId,
          ...RIVERSIDE,
          settings: {
            paymentDetails: {
              accountName: 'Riverside Montessori',
              bankName: 'Access Bank',
              accountNumber: '0987654321',
            },
          },
        },
      });
      await tx.term.create({
        data: {
          id: termId,
          schoolId,
          session: '2026/2027',
          name: 'FIRST',
          startsOn: toDbDate(asLocalDate('2026-09-07')),
          endsOn: toDbDate(asLocalDate('2026-12-11')),
        },
      });
      await tx.schoolClass.createMany({
        data: CLASSES.map((c, i) => ({
          id: classIds.get(c.code)!,
          schoolId,
          name: c.name,
          code: c.code,
          aliases: [],
          sortOrder: i + 1,
        })),
      });
      await tx.classFee.createMany({
        data: CLASSES.map((c) => ({
          schoolId,
          termId,
          classId: classIds.get(c.code)!,
          amountKobo: toDbKobo(toKobo(c.feeNaira * 100)),
        })),
      });

      for (const f of FAMILIES) {
        const familyId = randomUUID();
        const [fullName, relationship, phone] = f.guardian;
        await tx.family.create({
          data: {
            id: familyId,
            schoolId,
            code: f.code,
            displayName: `${fullName.split(' ').at(-1)} family`,
          },
        });
        await tx.guardian.create({
          data: {
            schoolId,
            familyId,
            fullName,
            relationship,
            phoneEncrypted: encryptField(phone, keys.fieldKey),
            phoneHash: hashForLookup(phone, keys.hashKey),
          },
        });
        for (const [firstName, lastName, classCode] of f.children) {
          const studentId = randomUUID();
          await tx.student.create({
            data: { id: studentId, schoolId, familyId, firstName, lastName },
          });
          await tx.enrolment.create({
            data: { schoolId, studentId, termId, classId: classIds.get(classCode)! },
          });
          students += 1;
        }
      }
    },
    { timeout: 60_000 },
  );
  return { outcome: 'created', schoolId, students };
}
