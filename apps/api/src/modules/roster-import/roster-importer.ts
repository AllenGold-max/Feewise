import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { rosterMappingSchema, toDbKobo, type RosterSkippedRows } from '@feewise/shared';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../../core/audit/audit.service';
import { encryptField, hashForLookup, parseKey } from '../../core/crypto/field-cipher';
import { ENV, type Env } from '../../core/env';
import { FileStore } from '../../core/files/file-store';
import { requireSchoolId } from '../../core/request-context';
import { TENANT_DB, tenantTransaction, type TenantDb } from '../../core/tenant/tenant-db';
import { readTable } from '../imports/reading/readers';
import { groupFamilies, readRoster, type RosterStudent } from './roster-mapping';

export type ExistingStudent = { id: string; familyId: string };
type StudentKey = Pick<RosterStudent, 'externalId' | 'firstName' | 'lastName' | 'classId'>;

// A student already on file is the same student when the school's ID matches, or, without an ID, when the same
// name is already in the same class this term. Re-importing a list updates rather than duplicates.
const idKey = (externalId: string) => `id:${externalId.toUpperCase()}`;
const nameKey = (s: StudentKey) =>
  `name:${s.firstName.toLowerCase()}|${s.lastName.toLowerCase()}|${s.classId}`;
export const existingKey = (s: StudentKey) => (s.externalId ? idKey(s.externalId) : nameKey(s));

export function matchExisting(
  existing: Map<string, ExistingStudent>,
  s: StudentKey,
): ExistingStudent | undefined {
  return (s.externalId ? existing.get(idKey(s.externalId)) : undefined) ?? existing.get(nameKey(s));
}

/** Students on file, keyed both ways, with the class they're in this term. */
export async function loadExistingStudents(
  db: TenantDb,
  termId: string,
): Promise<Map<string, ExistingStudent>> {
  const students = await db.student.findMany({
    select: {
      id: true,
      familyId: true,
      externalId: true,
      firstName: true,
      lastName: true,
      enrolments: { where: { termId }, select: { classId: true } },
    },
  });
  const map = new Map<string, ExistingStudent>();
  for (const s of students) {
    const value = { id: s.id, familyId: s.familyId };
    if (s.externalId) map.set(idKey(s.externalId), value);
    for (const e of s.enrolments)
      map.set(nameKey({ ...s, externalId: null, classId: e.classId }), value);
  }
  return map;
}

export type RosterOutcome = {
  termId: string;
  created: number;
  updated: number;
  families: number;
} | null;

/** Runs a confirmed student-list import (the `import-roster` job). Safe to run twice: existing students are updated. */
@Injectable()
export class RosterImporter {
  private readonly fieldKey: Buffer;
  private readonly hashKey: Buffer;

  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    private readonly files: FileStore,
    private readonly audit: AuditService,
    @Inject(ENV) env: Env,
  ) {
    this.fieldKey = parseKey(env.FIELD_ENCRYPTION_KEY, 'FIELD_ENCRYPTION_KEY');
    this.hashKey = parseKey(env.PHONE_HASH_KEY, 'PHONE_HASH_KEY');
  }

  async run(importId: string): Promise<RosterOutcome> {
    const imp = await this.db.rosterImport.findUnique({ where: { id: importId } });
    if (!imp || (imp.status !== 'QUEUED' && imp.status !== 'PROCESSING')) return null;
    await this.db.rosterImport.update({ where: { id: imp.id }, data: { status: 'PROCESSING' } });

    try {
      const schoolId = requireSchoolId();
      const mapping = rosterMappingSchema.parse(imp.mappingUsed);
      if (!imp.fileId) throw new Error('Student list file missing');
      const [classes, feeItems, existing, families, guardians] = await Promise.all([
        this.db.schoolClass.findMany({
          select: { id: true, name: true, code: true, aliases: true },
        }),
        this.db.feeItem.findMany({
          where: { termId: imp.termId },
          select: { id: true, name: true },
        }),
        loadExistingStudents(this.db, imp.termId),
        this.db.family.findMany({ select: { id: true, code: true } }),
        this.db.guardian.findMany({ select: { familyId: true, fullName: true, phoneHash: true } }),
      ]);
      const read = readRoster(await readTable(await this.files.get(imp.fileId)), mapping, {
        classes,
        feeItems,
      });
      const groups = groupFamilies(read.students, { groupByPhone: imp.groupByPhone });

      const familyByCode = new Map(
        families.flatMap((f) => (f.code ? [[f.code.toUpperCase(), f.id] as const] : [])),
      );
      const familyByPhone = new Map(
        guardians.flatMap((g) => (g.phoneHash ? [[g.phoneHash, g.familyId] as const] : [])),
      );
      const guardianKeys = new Set(
        guardians.map((g) => `${g.familyId}|${g.phoneHash ?? `name:${g.fullName.toLowerCase()}`}`),
      );

      const newFamilies: Prisma.FamilyCreateManyInput[] = [];
      const newGuardians: Prisma.GuardianCreateManyInput[] = [];
      const newStudents: Prisma.StudentCreateManyInput[] = [];
      const updates: Array<{ id: string; student: RosterStudent }> = [];
      const placed: Array<{ studentId: string; student: RosterStudent }> = [];

      for (const group of groups) {
        const members = group.map((i) => read.students[i]!);
        const hashes = members.flatMap((m) =>
          m.guardians.flatMap((g) => (g.phone ? [hashForLookup(g.phone, this.hashKey)] : [])),
        );
        const code = members.find((m) => m.familyCode)?.familyCode ?? null;
        let familyId =
          members.map((m) => matchExisting(existing, m)?.familyId).find(Boolean) ??
          (code ? familyByCode.get(code.toUpperCase()) : undefined) ??
          (imp.groupByPhone ? hashes.map((h) => familyByPhone.get(h)).find(Boolean) : undefined);
        if (!familyId) {
          familyId = randomUUID();
          newFamilies.push({
            id: familyId,
            schoolId,
            displayName: `${members[0]!.lastName} family`,
            code,
          });
          if (code) familyByCode.set(code.toUpperCase(), familyId);
        }

        for (const g of members.flatMap((m) => m.guardians)) {
          const hash = g.phone ? hashForLookup(g.phone, this.hashKey) : null;
          const key = `${familyId}|${hash ?? `name:${(g.name ?? '').toLowerCase()}`}`;
          if (guardianKeys.has(key) || (!g.name && !hash)) continue;
          guardianKeys.add(key);
          if (hash) familyByPhone.set(hash, familyId);
          newGuardians.push({
            schoolId,
            familyId,
            fullName: g.name ?? 'Parent',
            phoneEncrypted: g.phone ? encryptField(g.phone, this.fieldKey) : null,
            phoneHash: hash,
          });
        }

        for (const m of members) {
          const match = matchExisting(existing, m);
          if (match) {
            updates.push({ id: match.id, student: m });
            placed.push({ studentId: match.id, student: m });
          } else {
            const id = randomUUID();
            newStudents.push({
              id,
              schoolId,
              familyId,
              firstName: m.firstName,
              middleName: m.middleName,
              lastName: m.lastName,
              externalId: m.externalId,
            });
            placed.push({ studentId: id, student: m });
          }
        }
      }

      await tenantTransaction(
        this.db,
        async (tx) => {
          if (newFamilies.length) await tx.family.createMany({ data: newFamilies });
          if (newGuardians.length) await tx.guardian.createMany({ data: newGuardians });
          if (newStudents.length) await tx.student.createMany({ data: newStudents });
          for (const { id, student } of updates) {
            await tx.student.update({
              where: { id },
              data: {
                firstName: student.firstName,
                middleName: student.middleName,
                lastName: student.lastName,
                ...(student.externalId ? { externalId: student.externalId } : {}),
              },
            });
          }

          const studentIds = placed.map((p) => p.studentId);
          const enrolled = new Map(
            (
              await tx.enrolment.findMany({
                where: { termId: imp.termId, studentId: { in: studentIds } },
                select: { id: true, studentId: true },
              })
            ).map((e) => [e.studentId, e.id]),
          );
          const newEnrolments: Prisma.EnrolmentCreateManyInput[] = [];
          for (const { studentId, student } of placed) {
            const id = enrolled.get(studentId);
            const fields = {
              classId: student.classId,
              openingBalanceKobo: toDbKobo(student.openingBalanceKobo),
            };
            if (id) await tx.enrolment.update({ where: { id }, data: fields });
            else {
              const newId = randomUUID();
              enrolled.set(studentId, newId);
              newEnrolments.push({ id: newId, schoolId, studentId, termId: imp.termId, ...fields });
            }
          }
          if (newEnrolments.length) await tx.enrolment.createMany({ data: newEnrolments });

          // The extras columns in the list decide who takes each extra this term.
          const mappedItems = mapping.feeItems.map((f) => f.feeItemId);
          if (mappedItems.length) {
            const enrolmentIds = placed.map((p) => enrolled.get(p.studentId)!);
            await tx.enrolmentFeeItem.deleteMany({
              where: { enrolmentId: { in: enrolmentIds }, feeItemId: { in: mappedItems } },
            });
            const links = placed.flatMap((p) =>
              p.student.feeItemIds.map((feeItemId) => ({
                schoolId,
                enrolmentId: enrolled.get(p.studentId)!,
                feeItemId,
              })),
            );
            if (links.length) await tx.enrolmentFeeItem.createMany({ data: links });
          }

          await tx.rosterImport.update({
            where: { id: imp.id },
            data: {
              status: 'DONE',
              studentsCreated: newStudents.length,
              studentsUpdated: updates.length,
              familiesCreated: newFamilies.length,
              skippedRows: read.skipped as unknown as Prisma.InputJsonValue,
              finishedAt: new Date(),
            },
          });
        },
        { timeout: 180_000 },
      );

      const outcome = {
        created: newStudents.length,
        updated: updates.length,
        families: newFamilies.length,
        skipped: countSkipped(read.skipped),
      };
      await this.audit.record({
        action: 'roster.import',
        entityType: 'RosterImport',
        entityId: imp.id,
        meta: outcome,
      });
      return {
        termId: imp.termId,
        created: outcome.created,
        updated: outcome.updated,
        families: outcome.families,
      };
    } catch (error) {
      await this.db.rosterImport.update({
        where: { id: imp.id },
        data: { status: 'FAILED', errorCode: 'IMPORT_FAILED', finishedAt: new Date() },
      });
      throw error;
    }
  }
}

const countSkipped = (skipped: RosterSkippedRows[]) => skipped.reduce((n, s) => n + s.count, 0);
