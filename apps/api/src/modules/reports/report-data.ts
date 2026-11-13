import { Inject, Injectable } from '@nestjs/common';
import type { Suggestion } from '@feewise/matching';
import {
  expectedForEnrolment,
  fromDbDate,
  fromDbKobo,
  lagosToday,
  maskPhone,
  normalisePhone,
  termLabel,
  toDbDate,
  toKobo,
  type E164,
  type LocalDate,
  type ReportCredit,
} from '@feewise/shared';
import type { Term } from '@prisma/client';
import { decryptField, parseKey } from '../../core/crypto/field-cipher';
import { ENV, type Env } from '../../core/env';
import { TENANT_DB, type TenantDb } from '../../core/tenant/tenant-db';
import { enrolmentForMatching } from '../matching/match-input';
import { loadPeople, toRow, withOutcome } from '../matching/transfers.service';
import type { ReminderGuardian } from './reminder';
import type { ReportInput, ReportStudent } from './snapshot';

const STATUS: Record<string, ReportCredit['status']> = {
  AUTO_MATCHED: 'MATCHED',
  CONFIRMED: 'MATCHED',
  NEEDS_CONFIRMATION: 'TO_CONFIRM',
  NOT_A_FEE: 'NOT_A_FEE',
  DUPLICATE: 'DUPLICATE',
};

const DISCOUNT_NOTE: Record<string, string> = {
  SCHOLARSHIP: 'Has a scholarship.',
  SIBLING: 'Has a sibling discount.',
  STAFF: 'Staff child discount.',
  OTHER: 'Has a discount.',
};

export type FamilyContact = { guardians: ReminderGuardian[] };

export type ReportData = {
  input: ReportInput;
  /** Decrypted guardian contacts by family. Kept in memory only, for reminders and the XLSX. */
  contacts: Map<string, FamilyContact>;
  /** Each child's first name, by student ID, for reminders. */
  firstNames: Map<string, string>;
};

/** Reads everything a report shows as of a date. Payments dated after the as-of date are left out. */
@Injectable()
export class ReportDataLoader {
  private readonly phoneKey: Buffer;

  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    @Inject(ENV) env: Env,
  ) {
    this.phoneKey = parseKey(env.FIELD_ENCRYPTION_KEY, 'FIELD_ENCRYPTION_KEY');
  }

  currentTerm(): Promise<Term | null> {
    return this.db.term.findFirst({ where: { status: 'OPEN' }, orderBy: { startsOn: 'desc' } });
  }

  /** The statements imported for the term, cut off at the as-of date. */
  async statementPeriod(
    termId: string,
    asOf?: LocalDate,
  ): Promise<{ start: LocalDate; end: LocalDate } | null> {
    const span = await this.db.statementImport.aggregate({
      where: { termId, status: 'DONE' },
      _min: { periodStart: true },
      _max: { periodEnd: true },
    });
    if (!span._min.periodStart || !span._max.periodEnd) return null;
    const start = fromDbDate(span._min.periodStart);
    const end = fromDbDate(span._max.periodEnd);
    return { start, end: asOf && asOf < end ? asOf : end };
  }

  /** The end of the latest statement, so a report covers what has been imported; today when nothing has. */
  async defaultAsOf(termId: string): Promise<LocalDate> {
    return (await this.statementPeriod(termId))?.end ?? lagosToday();
  }

  async load(term: Term, asOf: LocalDate, nextReportOn: LocalDate): Promise<ReportData> {
    const until = toDbDate(asOf);
    const [
      school,
      classes,
      classFees,
      enrolments,
      allocations,
      transactions,
      openTransfers,
      people,
      statementPeriod,
    ] = await Promise.all([
      this.db.school.findFirstOrThrow({ select: { name: true } }),
      this.db.schoolClass.findMany({
        select: { id: true, name: true, sortOrder: true },
        orderBy: { sortOrder: 'asc' },
      }),
      this.db.classFee.findMany({ where: { termId: term.id } }),
      this.db.enrolment.findMany({
        where: { termId: term.id },
        include: {
          ...enrolmentForMatching,
          student: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              familyId: true,
              family: {
                select: {
                  guardians: {
                    select: { fullName: true, relationship: true, phoneEncrypted: true },
                    orderBy: { createdAt: 'asc' },
                  },
                },
              },
            },
          },
        },
      }),
      this.db.allocation.findMany({
        where: { enrolment: { termId: term.id }, transaction: { valueDate: { lte: until } } },
        select: {
          enrolmentId: true,
          amountKobo: true,
          transaction: { select: { valueDate: true } },
        },
      }),
      this.db.transaction.findMany({
        where: { termId: term.id, valueDate: { lte: until } },
        select: {
          amountKobo: true,
          importId: true,
          outcome: { select: { status: true, method: true, viaRule: true } },
        },
      }),
      this.db.transaction.findMany({
        where: {
          termId: term.id,
          valueDate: { lte: until },
          outcome: { status: 'NEEDS_CONFIRMATION' },
        },
        include: withOutcome,
      }),
      loadPeople(this.db),
      this.statementPeriod(term.id, asOf),
    ]);

    const feeOf = new Map(classFees.map((f) => [f.classId, fromDbKobo(f.amountKobo)]));
    const paid = new Map<string, number>();
    const lastPaid = new Map<string, LocalDate>();
    for (const a of allocations) {
      paid.set(a.enrolmentId, (paid.get(a.enrolmentId) ?? 0) + fromDbKobo(a.amountKobo));
      const on = fromDbDate(a.transaction.valueDate);
      if ((lastPaid.get(a.enrolmentId) ?? '') < on) lastPaid.set(a.enrolmentId, on);
    }

    const suggestionOf = (t: (typeof openTransfers)[number]) =>
      (t.outcome?.suggestion ?? null) as Suggestion | null;
    const waitingFor = new Set(
      openTransfers.flatMap((t) =>
        suggestionOf(t)?.action === 'APPLY' ? suggestionOf(t)!.studentIds : [],
      ),
    );

    const contacts = new Map<string, FamilyContact>();
    const firstNames = new Map<string, string>();
    const students: ReportStudent[] = enrolments.map((e) => {
      const s = e.student;
      let contact = contacts.get(s.familyId);
      if (!contact) {
        contact = {
          guardians: s.family.guardians.map((g) => ({
            fullName: g.fullName,
            relationship: g.relationship,
            phone: this.phone(g.phoneEncrypted),
          })),
        };
        contacts.set(s.familyId, contact);
      }
      firstNames.set(s.id, s.firstName);
      const phone = contact.guardians.find((g) => g.phone)?.phone ?? null;
      const breakdown = expectedForEnrolment({
        classFeeKobo: feeOf.get(e.classId) ?? toKobo(0),
        feeItemsKobo: e.feeItems.map((f) => fromDbKobo(f.feeItem.amountKobo)),
        discounts: e.discounts.map((d) =>
          d.kind === 'PERCENT'
            ? { kind: 'PERCENT' as const, percentBps: d.percentBps ?? 0 }
            : { kind: 'FIXED' as const, amountKobo: fromDbKobo(d.amountKobo ?? 0n) },
        ),
        openingBalanceKobo: fromDbKobo(e.openingBalanceKobo),
      });
      return {
        studentId: s.id,
        familyId: s.familyId,
        name: `${s.firstName} ${s.lastName}`,
        classId: e.classId,
        expectedKobo: breakdown.expectedKobo,
        paidKobo: toKobo(paid.get(e.id) ?? 0),
        lastPaymentOn: lastPaid.get(e.id) ?? null,
        phoneMasked: phone ? maskPhone(phone) : null,
        arrearsKobo: toKobo(Math.max(0, fromDbKobo(e.openingBalanceKobo))),
        discountLabel: e.discounts[0] ? (DISCOUNT_NOTE[e.discounts[0].reason] ?? null) : null,
        hasOpenTransfer: waitingFor.has(e.id),
      };
    });

    return {
      contacts,
      firstNames,
      input: {
        schoolName: school.name,
        termLabel: termLabel(term.name, term.session),
        asOf,
        statementPeriod,
        nextReportOn,
        classes,
        students,
        credits: transactions.map((t) => ({
          status: t.outcome ? (STATUS[t.outcome.status] ?? 'NOT_CHECKED') : 'NOT_CHECKED',
          method: t.outcome?.method ?? null,
          viaRememberedPayer: t.outcome?.viaRule ?? false,
          recordedByHand: t.importId === null,
          amountKobo: fromDbKobo(t.amountKobo),
        })),
        toConfirm: openTransfers.map((t) => {
          const row = toRow(t, people);
          const suggestion = suggestionOf(t);
          const likely =
            suggestion?.action === 'APPLY'
              ? suggestion.studentIds.map((id) => people.student(id))
              : [];
          return {
            transferId: row.id,
            valueDate: row.valueDate,
            postedAt: row.postedAt,
            amountKobo: row.amountKobo,
            narration: row.narration,
            sender: row.senderName,
            likelyMatch: likely.length > 0 ? likely.join(' and ') : null,
            whatToCheck: row.whatToCheck ?? '',
            likelyNotAFee: suggestion?.action === 'NOT_A_FEE' || suggestion?.action === 'DUPLICATE',
          };
        }),
      },
    };
  }

  private phone(token: string | null): E164 | null {
    if (!token) return null;
    return normalisePhone(decryptField(token, this.phoneKey));
  }
}
