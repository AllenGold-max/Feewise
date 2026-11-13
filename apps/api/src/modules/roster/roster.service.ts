import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  expectedForEnrolment,
  fromDbDate,
  fromDbKobo,
  sumKobo,
  termLabel,
  toKobo,
  type ClassFeeRow,
  type ExpectedBreakdown,
  type FeeSchedule,
  type Kobo,
  type SchoolOverview,
  type StudentDetail,
  type StudentList,
  type StudentListQuery,
  type StudentTag,
  type TermSummary,
} from '@feewise/shared';
import type { Prisma, Term } from '@prisma/client';
import { AuditService } from '../../core/audit/audit.service';
import { TENANT_DB, type TenantDb } from '../../core/tenant/tenant-db';

const enrolmentInclude = {
  student: { include: { family: { select: { _count: { select: { students: true } } } } } },
  schoolClass: true,
  feeItems: { include: { feeItem: true } },
  discounts: true,
} satisfies Prisma.EnrolmentInclude;
type EnrolmentRow = Prisma.EnrolmentGetPayload<{ include: typeof enrolmentInclude }>;

const fullName = (s: { firstName: string; middleName?: string | null; lastName: string }) =>
  [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');

/** Read-only roster and fee views for the current school. Never selects guardian phone columns; a student's detail is audited. */
@Injectable()
export class RosterService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  async overview(): Promise<SchoolOverview> {
    const school = await this.db.school.findFirstOrThrow({ select: { name: true, slug: true } });
    const term = await this.currentTerm();
    const [classCount, familyCount, familySizes, operatorRequests] = await Promise.all([
      this.db.schoolClass.count(),
      this.db.family.count(),
      this.db.student.groupBy({ by: ['familyId'], _count: { _all: true } }),
      this.db.operatorAssignment.count({ where: { status: 'PENDING' } }),
    ]);
    const enrolments = term ? await this.enrolments({ termId: term.id }) : [];
    const classFees = term ? await this.classFees(term.id) : new Map<string, Kobo>();
    const expected = enrolments.map((e) => this.breakdown(e, classFees));
    const withArrears = enrolments.filter((e) => e.openingBalanceKobo > 0n);
    const [collected, toConfirmCount, notCheckedCount] = term
      ? await Promise.all([
          this.db.allocation.aggregate({
            where: { enrolment: { termId: term.id } },
            _sum: { amountKobo: true },
          }),
          this.db.transactionOutcome.count({
            where: { status: 'NEEDS_CONFIRMATION', transaction: { termId: term.id } },
          }),
          this.db.transaction.count({ where: { termId: term.id, outcome: null } }),
        ])
      : [null, 0, 0];

    return {
      school,
      term: term ? summariseTerm(term) : null,
      studentCount: enrolments.length,
      classCount,
      familyCount,
      siblingFamilyCount: familySizes.filter((f) => f._count._all >= 2).length,
      expectedKobo: sumKobo(expected.map((b) => b.expectedKobo)),
      withArrearsCount: withArrears.length,
      arrearsKobo: sumKobo(withArrears.map((e) => fromDbKobo(e.openingBalanceKobo))),
      withDiscountCount: enrolments.filter((e) => e.discounts.length > 0).length,
      collectedKobo: fromDbKobo(collected?._sum.amountKobo ?? 0n),
      toConfirmCount,
      notCheckedCount,
      operatorRequests,
    };
  }

  async feeSchedule(): Promise<FeeSchedule> {
    const term = await this.currentTerm();
    if (!term) return { term: null, classes: [], feeItems: [] };

    const [classes, classFees, enrolments, feeItems] = await Promise.all([
      this.db.schoolClass.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.classFees(term.id),
      this.enrolments({ termId: term.id }),
      this.db.feeItem.findMany({
        where: { termId: term.id },
        include: {
          classes: { include: { schoolClass: true } },
          _count: { select: { enrolments: true } },
        },
        orderBy: { name: 'asc' },
      }),
    ]);

    const rows: ClassFeeRow[] = classes.map((c) => {
      const inClass = enrolments.filter((e) => e.classId === c.id);
      return {
        id: c.id,
        name: c.name,
        code: c.code,
        feeKobo: classFees.get(c.id) ?? toKobo(0),
        studentCount: inClass.length,
        expectedKobo: sumKobo(inClass.map((e) => this.breakdown(e, classFees).expectedKobo)),
      };
    });

    return {
      term: summariseTerm(term),
      classes: rows,
      feeItems: feeItems.map((item) => ({
        id: item.id,
        name: item.name,
        amountKobo: fromDbKobo(item.amountKobo),
        classNames: item.classes
          .map((fc) => fc.schoolClass)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((c) => c.name),
        studentCount: item._count.enrolments,
      })),
    };
  }

  async students(query: StudentListQuery): Promise<StudentList> {
    const { page, pageSize } = query;
    const term = await this.currentTerm();
    if (!term) return { term: null, items: [], total: 0, page, pageSize };

    const words = query.search?.split(/\s+/).filter(Boolean) ?? [];
    const where: Prisma.EnrolmentWhereInput = {
      termId: term.id,
      ...(query.class ? { schoolClass: { code: query.class } } : {}),
      ...(words.length > 0
        ? {
            AND: words.map((word) => ({
              student: {
                OR: [
                  { firstName: { contains: word, mode: 'insensitive' as const } },
                  { middleName: { contains: word, mode: 'insensitive' as const } },
                  { lastName: { contains: word, mode: 'insensitive' as const } },
                  { externalId: { contains: word, mode: 'insensitive' as const } },
                  { knownAs: { has: word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() } },
                ],
              },
            })),
          }
        : {}),
    };

    const [total, rows, classFees] = await Promise.all([
      this.db.enrolment.count({ where }),
      this.enrolments(where, { skip: (page - 1) * pageSize, take: pageSize }),
      this.classFees(term.id),
    ]);
    const paid = await this.paidByEnrolment(rows.map((e) => e.id));

    return {
      term: summariseTerm(term),
      total,
      page,
      pageSize,
      items: rows.map((e) => ({
        id: e.student.id,
        fullName: fullName(e.student),
        knownAs: e.student.knownAs,
        externalId: e.student.externalId,
        classCode: e.schoolClass.code,
        className: e.schoolClass.name,
        siblingCount: e.student.family._count.students - 1,
        expectedKobo: this.breakdown(e, classFees).expectedKobo,
        paidKobo: paid.get(e.id) ?? toKobo(0),
        tags: tagsFor(e),
      })),
    };
  }

  async student(studentId: string): Promise<StudentDetail> {
    const term = await this.currentTerm();
    const notFound = new NotFoundException("We couldn't find that student.");
    if (!term) throw notFound;

    const [enrolment] = await this.enrolments({ termId: term.id, studentId });
    if (!enrolment) throw notFound;

    const [family, classFees, allocations] = await Promise.all([
      this.db.family.findUniqueOrThrow({
        where: { id: enrolment.student.familyId },
        select: {
          displayName: true,
          code: true,
          guardians: {
            select: { fullName: true, relationship: true },
            orderBy: { createdAt: 'asc' },
          },
          students: {
            where: { id: { not: studentId } },
            select: {
              id: true,
              firstName: true,
              middleName: true,
              lastName: true,
              enrolments: {
                where: { termId: term.id },
                select: { schoolClass: { select: { name: true } } },
              },
            },
            orderBy: { firstName: 'asc' },
          },
        },
      }),
      this.classFees(term.id),
      this.db.allocation.findMany({
        where: { enrolmentId: enrolment.id },
        select: {
          amountKobo: true,
          transaction: {
            select: {
              id: true,
              valueDate: true,
              postedAt: true,
              amountKobo: true,
              outcome: { select: { status: true, method: true } },
            },
          },
        },
      }),
    ]);

    await this.audit.record({ action: 'student.view', entityType: 'Student', entityId: studentId });
    const fees = this.breakdown(enrolment, classFees);
    const ordered = [...allocations].sort(
      (a, b) =>
        a.transaction.valueDate.getTime() - b.transaction.valueDate.getTime() ||
        (a.transaction.postedAt?.getTime() ?? 0) - (b.transaction.postedAt?.getTime() ?? 0),
    );
    let balance: number = fees.expectedKobo;
    const payments = ordered.map((a) => {
      balance -= fromDbKobo(a.amountKobo);
      return {
        transferId: a.transaction.id,
        valueDate: fromDbDate(a.transaction.valueDate),
        appliedKobo: fromDbKobo(a.amountKobo),
        transferAmountKobo: fromDbKobo(a.transaction.amountKobo),
        method: a.transaction.outcome?.method ?? null,
        confirmedByPerson: a.transaction.outcome?.status === 'CONFIRMED',
        balanceAfterKobo: toKobo(balance),
      };
    });
    const paidKobo = sumKobo(payments.map((p) => p.appliedKobo));

    const s = enrolment.student;
    return {
      id: s.id,
      fullName: fullName(s),
      firstName: s.firstName,
      middleName: s.middleName,
      lastName: s.lastName,
      knownAs: s.knownAs,
      externalId: s.externalId,
      status: s.status,
      term: summariseTerm(term),
      classCode: enrolment.schoolClass.code,
      className: enrolment.schoolClass.name,
      family: { displayName: family.displayName, code: family.code, guardians: family.guardians },
      siblings: family.students.map((sib) => ({
        id: sib.id,
        fullName: fullName(sib),
        className: sib.enrolments[0]?.schoolClass.name ?? null,
      })),
      fees: {
        ...fees,
        feeItems: enrolment.feeItems.map((f) => ({
          name: f.feeItem.name,
          amountKobo: fromDbKobo(f.feeItem.amountKobo),
        })),
        tags: tagsFor(enrolment),
      },
      payments,
      paidKobo,
      balanceKobo: toKobo(fees.expectedKobo - paidKobo),
    };
  }

  // ─── helpers ───

  private async paidByEnrolment(enrolmentIds: string[]): Promise<Map<string, Kobo>> {
    const sums = await this.db.allocation.groupBy({
      by: ['enrolmentId'],
      where: { enrolmentId: { in: enrolmentIds } },
      _sum: { amountKobo: true },
    });
    return new Map(sums.map((s) => [s.enrolmentId, fromDbKobo(s._sum.amountKobo ?? 0n)]));
  }

  private currentTerm(): Promise<Term | null> {
    return this.db.term.findFirst({ where: { status: 'OPEN' }, orderBy: { startsOn: 'desc' } });
  }

  private async classFees(termId: string): Promise<Map<string, Kobo>> {
    const fees = await this.db.classFee.findMany({ where: { termId } });
    return new Map(fees.map((f) => [f.classId, fromDbKobo(f.amountKobo)]));
  }

  private enrolments(
    where: Prisma.EnrolmentWhereInput,
    page?: { skip: number; take: number },
  ): Promise<EnrolmentRow[]> {
    return this.db.enrolment.findMany({
      where,
      include: enrolmentInclude,
      orderBy: [
        { schoolClass: { sortOrder: 'asc' } },
        { student: { lastName: 'asc' } },
        { student: { firstName: 'asc' } },
      ],
      ...page,
    });
  }

  private breakdown(e: EnrolmentRow, classFees: Map<string, Kobo>): ExpectedBreakdown {
    return expectedForEnrolment({
      classFeeKobo: classFees.get(e.classId) ?? toKobo(0),
      feeItemsKobo: e.feeItems.map((f) => fromDbKobo(f.feeItem.amountKobo)),
      discounts: e.discounts.map((d) =>
        d.kind === 'PERCENT'
          ? { kind: 'PERCENT' as const, percentBps: d.percentBps ?? 0 }
          : { kind: 'FIXED' as const, amountKobo: fromDbKobo(d.amountKobo ?? 0n) },
      ),
      openingBalanceKobo: fromDbKobo(e.openingBalanceKobo),
    });
  }
}

function summariseTerm(term: Term): TermSummary {
  return {
    id: term.id,
    name: term.name,
    session: term.session,
    label: termLabel(term.name, term.session),
    startsOn: fromDbDate(term.startsOn),
    endsOn: fromDbDate(term.endsOn),
  };
}

function tagsFor(e: EnrolmentRow): StudentTag[] {
  return [
    ...e.feeItems.map((f): StudentTag => ({ kind: 'FEE_ITEM', name: f.feeItem.name })),
    ...e.discounts.map((d): StudentTag => ({
      kind: 'DISCOUNT',
      reason: d.reason,
      percentBps: d.percentBps,
      amountKobo: d.amountKobo === null ? null : fromDbKobo(d.amountKobo),
    })),
    ...(e.openingBalanceKobo > 0n
      ? [{ kind: 'ARREARS' as const, amountKobo: fromDbKobo(e.openingBalanceKobo) }]
      : []),
  ];
}
