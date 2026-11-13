import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  confidenceWord,
  reasonText,
  whatToCheck,
  type NameLookup,
  type Outcome,
  type Reason,
  type Suggestion,
} from '@feewise/matching';
import {
  expectedForEnrolment,
  fromDbDate,
  fromDbKobo,
  toKobo,
  type AppliedTo,
  type Kobo,
  type TransferDetail,
  type TransferList,
  type TransferListQuery,
  type TransferRow,
  type TransferStatus,
} from '@feewise/shared';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../../core/audit/audit.service';
import { TENANT_DB, type TenantDb } from '../../core/tenant/tenant-db';
import { DECIDED_BY_PEOPLE, enrolmentForMatching } from './match-input';

export const withOutcome = {
  outcome: true,
  allocations: { select: { enrolmentId: true, amountKobo: true }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.TransactionInclude;
type TransferWithOutcome = Prisma.TransactionGetPayload<{ include: typeof withOutcome }>;

/** Engine "students" are enrolments; screens link to students. */
export type People = NameLookup & {
  classOf(enrolmentId: string): string | null;
  studentIdOf(enrolmentId: string): string;
};

const STATUS: Record<string, TransferStatus> = {
  AUTO_MATCHED: 'MATCHED',
  CONFIRMED: 'MATCHED',
  NEEDS_CONFIRMATION: 'TO_CONFIRM',
  NOT_A_FEE: 'NOT_A_FEE',
  DUPLICATE: 'DUPLICATE',
};

/** Payments in, with what matching decided and why, in the words the screens show. */
@Injectable()
export class TransfersService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  async list(query: TransferListQuery): Promise<TransferList> {
    const scope: Prisma.TransactionWhereInput = query.importId ? { importId: query.importId } : {};
    const where: Prisma.TransactionWhereInput = {
      ...scope,
      ...(query.status === 'TO_CONFIRM' ? { outcome: { status: 'NEEDS_CONFIRMATION' } } : {}),
      ...(query.status === 'MATCHED'
        ? { outcome: { status: { in: ['AUTO_MATCHED', 'CONFIRMED'] } } }
        : {}),
    };
    // To-confirm lists read newest first (PLAN.md §8); so does everything else.
    const [total, sum, rows, matched, toConfirm, notChecked, people] = await Promise.all([
      this.db.transaction.count({ where }),
      this.db.transaction.aggregate({ where, _sum: { amountKobo: true } }),
      this.db.transaction.findMany({
        where,
        include: withOutcome,
        orderBy: [{ valueDate: 'desc' }, { postedAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.transaction.count({
        where: { ...scope, outcome: { status: { in: ['AUTO_MATCHED', 'CONFIRMED'] } } },
      }),
      this.db.transaction.count({ where: { ...scope, outcome: { status: 'NEEDS_CONFIRMATION' } } }),
      this.db.transaction.count({ where: { ...scope, outcome: null } }),
      this.people(),
    ]);
    await this.audit.record({
      action: 'transfers.view',
      entityType: 'Transaction',
      meta: {
        importId: query.importId ?? null,
        status: query.status,
        page: query.page,
        rows: rows.length,
      },
    });
    return {
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalKobo: fromDbKobo(sum._sum.amountKobo ?? 0n),
      counts: { matched, toConfirm, notChecked },
      items: rows.map((t) => toRow(t, people)),
    };
  }

  async detail(transferId: string): Promise<TransferDetail> {
    const [t, people] = await Promise.all([
      this.db.transaction.findUnique({ where: { id: transferId }, include: withOutcome }),
      this.people(),
    ]);
    if (!t) throw new NotFoundException("We couldn't find that payment.");
    await this.audit.record({ action: 'transfer.view', entityType: 'Transaction', entityId: t.id });

    const outcome = t.outcome;
    const suggestion = (outcome?.suggestion ?? null) as Suggestion | null;
    const [balances, duplicateOf] = await Promise.all([
      this.balances(suggestion?.studentIds ?? []),
      suggestion?.duplicateOf
        ? this.db.transaction.findUnique({
            where: { id: suggestion.duplicateOf },
            select: {
              id: true,
              valueDate: true,
              postedAt: true,
              amountKobo: true,
              narration: true,
            },
          })
        : null,
    ]);
    const person = (id: string) => ({
      studentId: people.studentIdOf(id),
      name: people.student(id),
      className: people.classOf(id),
    });
    return {
      ...toRow(t, people),
      reasons: ((outcome?.reasons ?? []) as Reason[]).map((r) => reasonText(r, people)),
      suggestion: suggestion
        ? {
            action: suggestion.action,
            students: suggestion.studentIds.map((id) => ({
              ...person(id),
              balanceKobo: balances.get(id) ?? toKobo(0),
            })),
            split: suggestion.allocations.map((a) => ({
              ...person(a.studentId),
              amountKobo: a.amountKobo,
            })),
            duplicateOfId: suggestion.duplicateOf,
          }
        : null,
      engineVersion: outcome?.engineVersion ?? null,
      decidedAt: outcome?.decidedAt?.toISOString() ?? null,
      decidedByPerson: outcome ? DECIDED_BY_PEOPLE.has(outcome.status) : false,
      duplicateOf: duplicateOf
        ? {
            id: duplicateOf.id,
            valueDate: fromDbDate(duplicateOf.valueDate),
            postedAt: duplicateOf.postedAt?.toISOString() ?? null,
            amountKobo: fromDbKobo(duplicateOf.amountKobo),
            narration: duplicateOf.narration,
          }
        : null,
    };
  }

  /** What each enrolment still owes now: expected − everything applied so far. */
  private async balances(enrolmentIds: string[]): Promise<Map<string, Kobo>> {
    if (enrolmentIds.length === 0) return new Map();
    const [enrolments, paid] = await Promise.all([
      this.db.enrolment.findMany({
        where: { id: { in: enrolmentIds } },
        include: enrolmentForMatching,
      }),
      this.db.allocation.groupBy({
        by: ['enrolmentId'],
        where: { enrolmentId: { in: enrolmentIds } },
        _sum: { amountKobo: true },
      }),
    ]);
    const fees = await this.db.classFee.findMany({
      where: { termId: { in: [...new Set(enrolments.map((e) => e.termId))] } },
    });
    const feeOf = new Map(fees.map((f) => [`${f.termId}:${f.classId}`, fromDbKobo(f.amountKobo)]));
    const paidOf = new Map(paid.map((p) => [p.enrolmentId, fromDbKobo(p._sum.amountKobo ?? 0n)]));
    return new Map(
      enrolments.map((e) => {
        const expected = expectedForEnrolment({
          classFeeKobo: feeOf.get(`${e.termId}:${e.classId}`) ?? toKobo(0),
          feeItemsKobo: e.feeItems.map((f) => fromDbKobo(f.feeItem.amountKobo)),
          discounts: e.discounts.map((d) =>
            d.kind === 'PERCENT'
              ? { kind: 'PERCENT' as const, percentBps: d.percentBps ?? 0 }
              : { kind: 'FIXED' as const, amountKobo: fromDbKobo(d.amountKobo ?? 0n) },
          ),
          openingBalanceKobo: fromDbKobo(e.openingBalanceKobo),
        }).expectedKobo;
        return [e.id, toKobo(expected - (paidOf.get(e.id) ?? 0))];
      }),
    );
  }

  private people(): Promise<People> {
    return loadPeople(this.db);
  }
}

/** Student names by enrolment ID (the engine's "student"), and class names. */
export async function loadPeople(db: TenantDb): Promise<People> {
  const [enrolments, classes] = await Promise.all([
    db.enrolment.findMany({
      select: {
        id: true,
        studentId: true,
        student: { select: { firstName: true, lastName: true } },
        schoolClass: { select: { name: true } },
      },
    }),
    db.schoolClass.findMany({ select: { id: true, name: true } }),
  ]);
  const byEnrolment = new Map(
    enrolments.map((e) => [
      e.id,
      {
        studentId: e.studentId,
        name: `${e.student.firstName} ${e.student.lastName}`,
        className: e.schoolClass.name,
      },
    ]),
  );
  const classNames = new Map(classes.map((c) => [c.id, c.name]));
  return {
    student: (id) => byEnrolment.get(id)?.name ?? 'a student',
    studentIdOf: (id) => byEnrolment.get(id)?.studentId ?? id,
    classOf: (id) => byEnrolment.get(id)?.className ?? null,
    className: (id) => classNames.get(id) ?? 'that class',
  };
}

export function toRow(t: TransferWithOutcome, people: People): TransferRow {
  const outcome = t.outcome;
  const appliedTo: AppliedTo[] = t.allocations.map((a) => ({
    studentId: people.studentIdOf(a.enrolmentId),
    name: people.student(a.enrolmentId),
    className: people.classOf(a.enrolmentId),
    amountKobo: fromDbKobo(a.amountKobo),
  }));
  const asOutcome = outcome
    ? ({
        creditId: t.id,
        status: outcome.status === 'NEEDS_CONFIRMATION' ? 'NEEDS_CONFIRMATION' : 'AUTO_MATCHED',
        method: outcome.method,
        viaRule: outcome.viaRule,
        confidence: outcome.confidence,
        reasons: outcome.reasons as Reason[],
        flags: outcome.flags as Outcome['flags'],
        allocations: [],
        suggestion: (outcome.suggestion ?? null) as Suggestion | null,
      } satisfies Outcome)
    : null;

  return {
    id: t.id,
    valueDate: fromDbDate(t.valueDate),
    postedAt: t.postedAt?.toISOString() ?? null,
    amountKobo: fromDbKobo(t.amountKobo),
    narration: t.narration,
    senderName: t.senderName,
    reference: t.reference,
    channel: t.channel,
    status: outcome ? (STATUS[outcome.status] ?? 'NOT_CHECKED') : 'NOT_CHECKED',
    method: outcome?.method ?? null,
    viaRememberedPayer: outcome?.viaRule ?? false,
    recordedByHand: t.importId === null,
    // A person typed it in, so there's no matching confidence to show.
    confidenceWord: outcome && t.importId !== null ? confidenceWord(outcome.confidence) : null,
    appliedTo,
    whatToCheck:
      asOutcome && outcome?.status === 'NEEDS_CONFIRMATION'
        ? whatToCheck(asOutcome, people) || null
        : null,
  };
}
