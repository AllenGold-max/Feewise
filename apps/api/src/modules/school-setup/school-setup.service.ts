import { randomUUID } from 'node:crypto';
import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  expectedForEnrolment,
  fromDbDate,
  fromDbKobo,
  termLabel,
  toDbDate,
  toDbKobo,
  toKobo,
  type Kobo,
  type NextTermInput,
  type NextTermPreview,
  type SchoolSetup,
  type TermDates,
} from '@feewise/shared';
import { Prisma, type Term } from '@prisma/client';
import { AuditService } from '../../core/audit/audit.service';
import { currentContext, requireSchoolId } from '../../core/request-context';
import { TENANT_DB, tenantTransaction, type TenantDb } from '../../core/tenant/tenant-db';
import { QUEUES } from '../../queues';
import type { MatchQueue } from '../matching/match.service';
import {
  defaultPromotions,
  nextTermOf,
  planRollover,
  type Promotion,
  type RolloverPlan,
} from './rollover';

const enrolmentWithFees = {
  student: { select: { status: true } },
  feeItems: { include: { feeItem: { select: { id: true, name: true, amountKobo: true } } } },
  discounts: true,
} satisfies Prisma.EnrolmentInclude;
type EnrolmentWithFees = Prisma.EnrolmentGetPayload<{ include: typeof enrolmentWithFees }>;

const isUniqueClash = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * Running the school year (PLAN.md §11 Phase 9). Fee changes re-match the transfers still waiting, so their
 * suggestions use the new amounts; people's decisions are never changed.
 */
@Injectable()
export class SchoolSetupService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    private readonly audit: AuditService,
    @InjectQueue(QUEUES.matchTerm) private readonly matchQueue: MatchQueue,
  ) {}

  async setup(): Promise<SchoolSetup> {
    const term = await this.currentTerm();
    const [classes, toConfirmCount] = await Promise.all([
      this.db.schoolClass.findMany({ orderBy: { sortOrder: 'asc' } }),
      term
        ? this.db.transactionOutcome.count({
            where: { status: 'NEEDS_CONFIRMATION', transaction: { termId: term.id } },
          })
        : 0,
    ]);
    if (!term) return { term: null, classes: [], feeItems: [], next: null, toConfirmCount };

    const [fees, counts, feeItems] = await Promise.all([
      this.db.classFee.findMany({ where: { termId: term.id } }),
      this.db.enrolment.groupBy({
        by: ['classId'],
        where: { termId: term.id },
        _count: { _all: true },
      }),
      this.db.feeItem.findMany({
        where: { termId: term.id },
        include: {
          classes: { select: { classId: true } },
          _count: { select: { enrolments: true } },
        },
        orderBy: { name: 'asc' },
      }),
    ]);
    const feeOf = new Map(fees.map((f) => [f.classId, fromDbKobo(f.amountKobo)]));
    const countOf = new Map(counts.map((c) => [c.classId, c._count._all]));
    const next = nextTermOf(term);
    return {
      term: {
        id: term.id,
        label: termLabel(term.name, term.session),
        startsOn: fromDbDate(term.startsOn),
        endsOn: fromDbDate(term.endsOn),
      },
      classes: classes.map((c) => ({
        id: c.id,
        name: c.name,
        code: c.code,
        sortOrder: c.sortOrder,
        feeKobo: feeOf.get(c.id) ?? toKobo(0),
        studentCount: countOf.get(c.id) ?? 0,
      })),
      feeItems: feeItems.map((f) => ({
        id: f.id,
        name: f.name,
        amountKobo: fromDbKobo(f.amountKobo),
        classIds: f.classes.map((c) => c.classId),
        studentCount: f._count.enrolments,
      })),
      next: {
        label: termLabel(next.name, next.session),
        newSession: next.newSession,
        promotions: next.newSession ? defaultPromotions(classes) : [],
      },
      toConfirmCount,
    };
  }

  // ─── Term, classes and fees ───

  async updateTermDates(dates: TermDates): Promise<void> {
    const term = await this.requireTerm();
    await this.db.term.update({
      where: { id: term.id },
      data: { startsOn: toDbDate(dates.startsOn), endsOn: toDbDate(dates.endsOn) },
    });
    await this.audit.record({ action: 'term.update', entityType: 'Term', entityId: term.id });
  }

  async addClass(input: { name: string; code: string; feeKobo: Kobo }): Promise<void> {
    const term = await this.requireTerm();
    const last = await this.db.schoolClass.aggregate({ _max: { sortOrder: true } });
    const id = randomUUID();
    try {
      await tenantTransaction(this.db, async (tx) => {
        await tx.schoolClass.create({
          data: {
            id,
            schoolId: requireSchoolId(),
            name: input.name,
            code: input.code,
            aliases: [],
            sortOrder: (last._max.sortOrder ?? 0) + 1,
          },
        });
        await tx.classFee.create({
          data: {
            schoolId: requireSchoolId(),
            termId: term.id,
            classId: id,
            amountKobo: toDbKobo(input.feeKobo),
          },
        });
      });
    } catch (error) {
      if (isUniqueClash(error))
        throw new ConflictException(`Another class already uses the code ${input.code}.`);
      throw error;
    }
    await this.audit.record({ action: 'class.create', entityType: 'SchoolClass', entityId: id });
  }

  async updateClass(
    classId: string,
    patch: { name?: string; code?: string; feeKobo?: Kobo },
  ): Promise<void> {
    const term = await this.requireTerm();
    await this.requireClass(classId);
    try {
      if (patch.name !== undefined || patch.code !== undefined) {
        await this.db.schoolClass.update({
          where: { id: classId },
          data: { name: patch.name, code: patch.code },
        });
      }
    } catch (error) {
      if (isUniqueClash(error))
        throw new ConflictException(`Another class already uses the code ${patch.code}.`);
      throw error;
    }
    if (patch.feeKobo !== undefined) {
      await this.db.classFee.upsert({
        where: { termId_classId: { termId: term.id, classId } },
        create: {
          schoolId: requireSchoolId(),
          termId: term.id,
          classId,
          amountKobo: toDbKobo(patch.feeKobo),
        },
        update: { amountKobo: toDbKobo(patch.feeKobo) },
      });
      await this.rematch(term);
    }
    await this.audit.record({
      action: 'class.update',
      entityType: 'SchoolClass',
      entityId: classId,
      meta: { feeChanged: patch.feeKobo !== undefined },
    });
  }

  async reorderClasses(classIds: string[]): Promise<void> {
    const classes = await this.db.schoolClass.findMany({ select: { id: true } });
    const known = new Set(classes.map((c) => c.id));
    if (
      classIds.length !== known.size ||
      !classIds.every((id) => known.has(id)) ||
      new Set(classIds).size !== classIds.length
    ) {
      throw new BadRequestException('List every class exactly once.');
    }
    await tenantTransaction(this.db, async (tx) => {
      for (const [i, id] of classIds.entries())
        await tx.schoolClass.update({ where: { id }, data: { sortOrder: i + 1 } });
    });
    await this.audit.record({
      action: 'class.reorder',
      entityType: 'School',
      entityId: requireSchoolId(),
    });
  }

  /** Only a class nobody has ever been in: past terms' records point at it. */
  async removeClass(classId: string): Promise<void> {
    await this.requireClass(classId);
    if ((await this.db.enrolment.count({ where: { classId } })) > 0) {
      throw new ConflictException(
        'Students are or have been in this class, so it can’t be removed. Move this term’s students to another class instead.',
      );
    }
    await tenantTransaction(this.db, async (tx) => {
      await tx.feeItemClass.deleteMany({ where: { classId } });
      await tx.classFee.deleteMany({ where: { classId } });
      await tx.schoolClass.delete({ where: { id: classId } });
    });
    await this.audit.record({
      action: 'class.remove',
      entityType: 'SchoolClass',
      entityId: classId,
    });
  }

  async addFeeItem(input: { name: string; amountKobo: Kobo; classIds: string[] }): Promise<void> {
    const term = await this.requireTerm();
    await this.requireClasses(input.classIds);
    const id = randomUUID();
    try {
      await tenantTransaction(this.db, async (tx) => {
        await tx.feeItem.create({
          data: {
            id,
            schoolId: requireSchoolId(),
            termId: term.id,
            name: input.name,
            amountKobo: toDbKobo(input.amountKobo),
          },
        });
        await tx.feeItemClass.createMany({
          data: input.classIds.map((classId) => ({
            schoolId: requireSchoolId(),
            feeItemId: id,
            classId,
          })),
        });
      });
    } catch (error) {
      if (isUniqueClash(error))
        throw new ConflictException(`There’s already an extra called ${input.name}.`);
      throw error;
    }
    await this.audit.record({ action: 'fee_item.create', entityType: 'FeeItem', entityId: id });
  }

  async updateFeeItem(
    feeItemId: string,
    patch: { name?: string; amountKobo?: Kobo; classIds?: string[] },
  ): Promise<void> {
    const term = await this.requireTerm();
    const item = await this.db.feeItem.findFirst({ where: { id: feeItemId, termId: term.id } });
    if (!item) throw new NotFoundException('We couldn’t find that extra.');
    if (patch.classIds) await this.requireClasses(patch.classIds);
    try {
      await tenantTransaction(this.db, async (tx) => {
        await tx.feeItem.update({
          where: { id: feeItemId },
          data: {
            name: patch.name,
            amountKobo: patch.amountKobo === undefined ? undefined : toDbKobo(patch.amountKobo),
          },
        });
        if (patch.classIds) {
          await tx.feeItemClass.deleteMany({ where: { feeItemId } });
          await tx.feeItemClass.createMany({
            data: patch.classIds.map((classId) => ({
              schoolId: requireSchoolId(),
              feeItemId,
              classId,
            })),
          });
          // Students in classes that no longer offer it stop paying for it.
          await tx.enrolmentFeeItem.deleteMany({
            where: { feeItemId, enrolment: { classId: { notIn: patch.classIds } } },
          });
        }
      });
    } catch (error) {
      if (isUniqueClash(error))
        throw new ConflictException(`There’s already an extra called ${patch.name}.`);
      throw error;
    }
    if (patch.amountKobo !== undefined || patch.classIds) await this.rematch(term);
    await this.audit.record({
      action: 'fee_item.update',
      entityType: 'FeeItem',
      entityId: feeItemId,
    });
  }

  /** Stops charging the extra this term: the students who took it no longer pay for it. */
  async removeFeeItem(feeItemId: string): Promise<void> {
    const term = await this.requireTerm();
    const item = await this.db.feeItem.findFirst({ where: { id: feeItemId, termId: term.id } });
    if (!item) throw new NotFoundException('We couldn’t find that extra.');
    const takers = await this.db.enrolmentFeeItem.count({ where: { feeItemId } });
    await tenantTransaction(this.db, async (tx) => {
      await tx.enrolmentFeeItem.deleteMany({ where: { feeItemId } });
      await tx.feeItemClass.deleteMany({ where: { feeItemId } });
      await tx.feeItem.delete({ where: { id: feeItemId } });
    });
    if (takers > 0) await this.rematch(term);
    await this.audit.record({
      action: 'fee_item.remove',
      entityType: 'FeeItem',
      entityId: feeItemId,
      meta: { students: takers },
    });
  }

  // ─── Students ───

  async moveStudent(studentId: string, classId: string): Promise<void> {
    const term = await this.requireTerm();
    await this.requireClass(classId);
    const enrolment = await this.db.enrolment.findFirst({ where: { studentId, termId: term.id } });
    if (!enrolment) throw new NotFoundException('That student isn’t in a class this term.');
    await this.db.enrolment.update({ where: { id: enrolment.id }, data: { classId } });
    await this.rematch(term);
    await this.audit.record({ action: 'student.move', entityType: 'Student', entityId: studentId });
  }

  /** Marks a student as having left: they stay on this term's records, but aren't carried into the next. */
  async setStudentStatus(studentId: string, status: 'ACTIVE' | 'WITHDRAWN'): Promise<void> {
    const student = await this.db.student.findFirst({ where: { id: studentId } });
    if (!student) throw new NotFoundException('We couldn’t find that student.');
    await this.db.student.update({ where: { id: studentId }, data: { status } });
    await this.audit.record({
      action: status === 'WITHDRAWN' ? 'student.withdraw' : 'student.reinstate',
      entityType: 'Student',
      entityId: studentId,
    });
  }

  // ─── The next term ───

  async previewNextTerm(input: NextTermInput): Promise<NextTermPreview> {
    const { term, plan, next, classes, toConfirmCount } = await this.plan(input.promotions);
    const names = new Map(classes.map((c) => [c.id, c.name]));
    const byClass = new Map<
      string,
      { fromClass: string; toClass: string | null; students: number }
    >();
    const enrolments = await this.db.enrolment.findMany({
      where: { termId: term.id, student: { status: 'ACTIVE' } },
      select: { classId: true },
    });
    const target = new Map(input.promotions.map((p) => [p.fromClassId, p.toClassId]));
    for (const e of enrolments) {
      const to = next.newSession ? (target.get(e.classId) ?? null) : e.classId;
      const key = `${e.classId}>${to}`;
      const row = byClass.get(key) ?? {
        fromClass: names.get(e.classId) ?? '',
        toClass: to ? (names.get(to) ?? null) : null,
        students: 0,
      };
      row.students += 1;
      byClass.set(key, row);
    }
    return {
      label: termLabel(next.name, next.session),
      newSession: next.newSession,
      continuing: plan.moves.length,
      leaving: plan.leaving.length,
      notContinuing: plan.notContinuing,
      arrearsKobo: plan.arrearsKobo,
      creditKobo: plan.creditKobo,
      toConfirmCount,
      byClass: classes.flatMap((c) => [...byClass.values()].filter((r) => r.fromClass === c.name)),
    };
  }

  /**
   * Opens the next term: copies fees and extras, carries every continuing student forward (with what they owe or
   * have in credit, their extras and their discounts), marks the top class as left at a new session, and closes
   * this term. One transaction, so a school is never left between terms.
   */
  async startNextTerm(input: NextTermInput): Promise<{ label: string }> {
    const { term, plan, next, enrolments, toConfirmCount } = await this.plan(input.promotions);
    if (toConfirmCount > 0 && !input.carryAnyway) {
      throw new ConflictException(
        `${toConfirmCount} ${toConfirmCount === 1 ? 'transfer is' : 'transfers are'} still waiting to be confirmed, so some balances may be wrong. Confirm them first, or choose to carry the balances forward anyway.`,
      );
    }
    if (await this.db.term.findFirst({ where: { session: next.session, name: next.name } })) {
      throw new ConflictException(`${termLabel(next.name, next.session)} already exists.`);
    }
    const schoolId = requireSchoolId();
    const newTermId = randomUUID();
    const byEnrolment = new Map(enrolments.map((e) => [e.id, e]));

    await tenantTransaction(
      this.db,
      async (tx) => {
        await tx.term.create({
          data: {
            id: newTermId,
            schoolId,
            session: next.session,
            name: next.name,
            startsOn: toDbDate(input.startsOn),
            endsOn: toDbDate(input.endsOn),
          },
        });
        const fees = await tx.classFee.findMany({ where: { termId: term.id } });
        await tx.classFee.createMany({
          data: fees.map((f) => ({
            schoolId,
            termId: newTermId,
            classId: f.classId,
            amountKobo: f.amountKobo,
          })),
        });

        const items = await tx.feeItem.findMany({
          where: { termId: term.id },
          include: { classes: { select: { classId: true } } },
        });
        const newItemId = new Map(items.map((i) => [i.id, randomUUID()]));
        await tx.feeItem.createMany({
          data: items.map((i) => ({
            id: newItemId.get(i.id)!,
            schoolId,
            termId: newTermId,
            name: i.name,
            amountKobo: i.amountKobo,
          })),
        });
        await tx.feeItemClass.createMany({
          data: items.flatMap((i) =>
            i.classes.map((c) => ({
              schoolId,
              feeItemId: newItemId.get(i.id)!,
              classId: c.classId,
            })),
          ),
        });

        const moved = plan.moves.map((m) => ({ ...m, id: randomUUID() }));
        await tx.enrolment.createMany({
          data: moved.map((m) => ({
            id: m.id,
            schoolId,
            studentId: m.studentId,
            termId: newTermId,
            classId: m.toClassId,
            openingBalanceKobo: toDbKobo(m.openingBalanceKobo),
          })),
        });
        await tx.enrolmentFeeItem.createMany({
          data: moved.flatMap((m) =>
            byEnrolment.get(m.fromEnrolmentId)!.feeItems.map((f) => ({
              schoolId,
              enrolmentId: m.id,
              feeItemId: newItemId.get(f.feeItemId)!,
            })),
          ),
        });
        await tx.discount.createMany({
          data: moved.flatMap((m) =>
            byEnrolment.get(m.fromEnrolmentId)!.discounts.map((d) => ({
              schoolId,
              enrolmentId: m.id,
              kind: d.kind,
              percentBps: d.percentBps,
              amountKobo: d.amountKobo,
              reason: d.reason,
              note: d.note,
            })),
          ),
        });
        if (plan.leaving.length > 0) {
          await tx.student.updateMany({
            where: { id: { in: plan.leaving.map((l) => l.studentId) } },
            data: { status: 'GRADUATED' },
          });
        }
        await tx.term.update({ where: { id: term.id }, data: { status: 'CLOSED' } });
      },
      { timeout: 180_000 },
    );

    await this.audit.record({
      action: 'term.start',
      entityType: 'Term',
      entityId: newTermId,
      meta: {
        fromTermId: term.id,
        students: plan.moves.length,
        leaving: plan.leaving.length,
        carriedAnyway: toConfirmCount > 0,
      },
    });
    return { label: termLabel(next.name, next.session) };
  }

  // ─── helpers ───

  private async plan(promotions: Promotion[]) {
    const term = await this.requireTerm();
    const next = nextTermOf(term);
    const classes = await this.db.schoolClass.findMany({ orderBy: { sortOrder: 'asc' } });
    const known = new Set(classes.map((c) => c.id));
    if (
      promotions.some(
        (p) => !known.has(p.fromClassId) || (p.toClassId !== null && !known.has(p.toClassId)),
      )
    ) {
      throw new BadRequestException('One of those classes isn’t this school’s.');
    }
    const [enrolments, fees, paid, toConfirmCount] = await Promise.all([
      this.db.enrolment.findMany({ where: { termId: term.id }, include: enrolmentWithFees }),
      this.db.classFee.findMany({ where: { termId: term.id } }),
      this.db.allocation.groupBy({
        by: ['enrolmentId'],
        where: { enrolment: { termId: term.id } },
        _sum: { amountKobo: true },
      }),
      this.db.transactionOutcome.count({
        where: { status: 'NEEDS_CONFIRMATION', transaction: { termId: term.id } },
      }),
    ]);
    const feeOf = new Map(fees.map((f) => [f.classId, fromDbKobo(f.amountKobo)]));
    const paidOf = new Map(paid.map((p) => [p.enrolmentId, fromDbKobo(p._sum.amountKobo ?? 0n)]));
    let plan: RolloverPlan;
    try {
      plan = planRollover({
        newSession: next.newSession,
        promotions,
        enrolments: enrolments.map((e) => ({
          enrolmentId: e.id,
          studentId: e.studentId,
          classId: e.classId,
          status: e.student.status,
          balanceKobo: toKobo(expected(e, feeOf) - (paidOf.get(e.id) ?? 0)),
        })),
      });
    } catch (error) {
      if (error instanceof RangeError) throw new BadRequestException(error.message);
      throw error;
    }
    return { term, next, plan, classes, enrolments, toConfirmCount };
  }

  private async rematch(term: Term): Promise<void> {
    await this.matchQueue.add(
      'match',
      {
        schoolId: requireSchoolId(),
        termId: term.id,
        fromScratch: false,
        userId: currentContext()?.userId ?? null,
      },
      { removeOnComplete: 100, removeOnFail: 500 },
    );
  }

  private currentTerm(): Promise<Term | null> {
    return this.db.term.findFirst({ where: { status: 'OPEN' }, orderBy: { startsOn: 'desc' } });
  }

  private async requireTerm(): Promise<Term> {
    const term = await this.currentTerm();
    if (!term) throw new BadRequestException('There’s no open term.');
    return term;
  }

  private async requireClass(classId: string): Promise<void> {
    if (!(await this.db.schoolClass.findFirst({ where: { id: classId }, select: { id: true } }))) {
      throw new NotFoundException('We couldn’t find that class.');
    }
  }

  private async requireClasses(classIds: string[]): Promise<void> {
    const found = await this.db.schoolClass.count({ where: { id: { in: classIds } } });
    if (found !== new Set(classIds).size)
      throw new BadRequestException('One of those classes isn’t this school’s.');
  }
}

function expected(e: EnrolmentWithFees, feeOf: Map<string, Kobo>): number {
  return expectedForEnrolment({
    classFeeKobo: feeOf.get(e.classId) ?? toKobo(0),
    feeItemsKobo: e.feeItems.map((f) => fromDbKobo(f.feeItem.amountKobo)),
    discounts: e.discounts.map((d) =>
      d.kind === 'PERCENT'
        ? { kind: 'PERCENT' as const, percentBps: d.percentBps ?? 0 }
        : { kind: 'FIXED' as const, amountKobo: fromDbKobo(d.amountKobo ?? 0n) },
    ),
    openingBalanceKobo: fromDbKobo(e.openingBalanceKobo),
  }).expectedKobo;
}
