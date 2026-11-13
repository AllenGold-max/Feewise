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
  formatNaira,
  fromDbKobo,
  toDbKobo,
  toKobo,
  type DecisionResult,
  type ReviewDecision,
} from '@feewise/shared';
import { AuditService } from '../../core/audit/audit.service';
import { currentContext, requireSchoolId } from '../../core/request-context';
import { TENANT_DB, tenantTransaction, type TenantDb } from '../../core/tenant/tenant-db';
import { QUEUES } from '../../queues';
import { DECIDED_BY_PEOPLE, enrolmentForMatching } from '../matching/match-input';
import type { MatchQueue } from '../matching/match.service';
import { aliasesToRemember, methodForDecision } from './remember';

const STATUS_FOR: Record<ReviewDecision['action'], DecisionResult['status']> = {
  APPLY: 'CONFIRMED',
  NOT_A_FEE: 'NOT_A_FEE',
  DUPLICATE: 'DUPLICATE',
};

/**
 * A person's decision on a transfer to confirm. People's decisions are final for the engine (it never re-decides
 * them), can be undone by a person, and teach Feewise remembered payers. Every decision is audit-logged.
 */
@Injectable()
export class ReviewService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    private readonly audit: AuditService,
    @InjectQueue(QUEUES.matchTerm) private readonly matchQueue: MatchQueue,
  ) {}

  async decide(transferId: string, decision: ReviewDecision): Promise<DecisionResult> {
    const schoolId = requireSchoolId();
    const userId = currentContext()?.userId ?? null;
    const transfer = await this.db.transaction.findUnique({
      where: { id: transferId },
      include: { outcome: true },
    });
    if (!transfer) throw new NotFoundException("We couldn't find that payment.");
    if (transfer.outcome && DECIDED_BY_PEOPLE.has(transfer.outcome.status))
      throw new ConflictException('Someone has already decided this payment.');

    const status = STATUS_FOR[decision.action];
    const amount = fromDbKobo(transfer.amountKobo);
    let allocations: Array<{ enrolmentId: string; amountKobo: number }> = [];
    let method: ReturnType<typeof methodForDecision> | null = null;
    let remembered: string[] = [];
    let aliases: ReturnType<typeof aliasesToRemember> = [];

    if (decision.action === 'APPLY') {
      const studentIds = decision.allocations.map((a) => a.studentId);
      if (new Set(studentIds).size !== studentIds.length)
        throw new BadRequestException('Each child can only appear once.');
      const total = decision.allocations.reduce((s, a) => s + a.amountKobo, 0);
      if (total !== amount)
        throw new BadRequestException(
          `The amounts must add up to ${formatNaira(toKobo(amount), { kobo: true })}.`,
        );

      const enrolments = await this.db.enrolment.findMany({
        where: { termId: transfer.termId, studentId: { in: studentIds } },
        include: enrolmentForMatching,
      });
      if (enrolments.length !== studentIds.length)
        throw new BadRequestException('One of those students isn’t enrolled this term.');
      const byStudent = new Map(enrolments.map((e) => [e.studentId, e]));

      const [classFees, paidBefore] = await Promise.all([
        this.db.classFee.findMany({
          where: { termId: transfer.termId, classId: { in: enrolments.map((e) => e.classId) } },
        }),
        this.db.allocation.groupBy({
          by: ['enrolmentId'],
          where: { enrolmentId: { in: enrolments.map((e) => e.id) } },
          _sum: { amountKobo: true },
        }),
      ]);
      const feeOf = new Map(classFees.map((f) => [f.classId, fromDbKobo(f.amountKobo)]));
      const paidOf = new Map(
        paidBefore.map((p) => [p.enrolmentId, fromDbKobo(p._sum.amountKobo ?? 0n)]),
      );

      allocations = decision.allocations.map((a) => ({
        enrolmentId: byStudent.get(a.studentId)!.id,
        amountKobo: a.amountKobo,
      }));
      method = methodForDecision(
        decision.allocations.map((a) => {
          const e = byStudent.get(a.studentId)!;
          const expected = expectedForEnrolment({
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
            amountKobo: a.amountKobo,
            expectedKobo: expected.expectedKobo,
            paidBeforeKobo: paidOf.get(e.id) ?? 0,
          };
        }),
      );
      if (decision.remember) {
        aliases = aliasesToRemember(
          transfer,
          decision.allocations.map((a) => ({
            studentId: a.studentId,
            familyId: byStudent.get(a.studentId)!.student.familyId,
          })),
        );
      }
    }

    const savedAliasIds: string[] = [];
    await tenantTransaction(this.db, async (tx) => {
      const decided = {
        status,
        method,
        decidedById: userId,
        decidedAt: new Date(),
        decisionNote: decision.note ?? null,
      };
      await tx.transactionOutcome.upsert({
        where: { transactionId: transfer.id },
        update: decided,
        create: {
          schoolId,
          transactionId: transfer.id,
          confidence: 0,
          engineVersion: 'person',
          ...decided,
        },
      });
      await tx.allocation.deleteMany({ where: { transactionId: transfer.id } });
      if (allocations.length > 0) {
        await tx.allocation.createMany({
          data: allocations.map((a) => ({
            schoolId,
            transactionId: transfer.id,
            enrolmentId: a.enrolmentId,
            amountKobo: toDbKobo(toKobo(a.amountKobo)),
          })),
        });
      }
      for (const alias of aliases) {
        const fields = {
          familyId: alias.familyId,
          studentId: alias.studentId,
          sourceTransactionId: transfer.id,
          createdById: userId,
          disabledAt: null,
        };
        const saved = await tx.payerAlias.upsert({
          where: {
            schoolId_kind_normalisedText: {
              schoolId,
              kind: alias.kind,
              normalisedText: alias.text,
            },
          },
          update: fields,
          create: { schoolId, kind: alias.kind, normalisedText: alias.text, ...fields },
        });
        savedAliasIds.push(saved.id);
        remembered.push(alias.text);
      }
    });

    await this.audit.record({
      action: `transfer.${status === 'CONFIRMED' ? 'confirm' : status === 'NOT_A_FEE' ? 'not_a_fee' : 'duplicate'}`,
      entityType: 'Transaction',
      entityId: transfer.id,
      meta: { students: allocations.length, remembered: savedAliasIds.length },
    });
    for (const aliasId of savedAliasIds)
      await this.audit.record({
        action: 'payer.remember',
        entityType: 'PayerAlias',
        entityId: aliasId,
        meta: { transferId: transfer.id },
      });

    await this.rematch(transfer.termId);
    remembered = [...new Set(remembered)];
    return { transferId: transfer.id, status, remembered };
  }

  /** Undo: the transfer goes back to "to confirm", its payments are removed, and payers learned from it are forgotten. */
  async reopen(transferId: string): Promise<{ transferId: string }> {
    const transfer = await this.db.transaction.findUnique({
      where: { id: transferId },
      include: { outcome: true },
    });
    if (!transfer) throw new NotFoundException("We couldn't find that payment.");
    if (transfer.importId === null)
      throw new ConflictException(
        'This payment was recorded by hand, so it can’t be sent back to confirm. Remove it instead.',
      );
    if (!transfer.outcome || !DECIDED_BY_PEOPLE.has(transfer.outcome.status))
      throw new ConflictException('There is no decision to undo on this payment.');

    await tenantTransaction(this.db, async (tx) => {
      await tx.allocation.deleteMany({ where: { transactionId: transfer.id } });
      await tx.payerAlias.deleteMany({ where: { sourceTransactionId: transfer.id } });
      await tx.transactionOutcome.update({
        where: { transactionId: transfer.id },
        data: {
          status: 'NEEDS_CONFIRMATION',
          method: null,
          decidedById: null,
          decidedAt: null,
          decisionNote: null,
        },
      });
    });
    await this.audit.record({
      action: 'transfer.reopen',
      entityType: 'Transaction',
      entityId: transfer.id,
      meta: { previous: transfer.outcome.status },
    });
    await this.rematch(transfer.termId);
    return { transferId: transfer.id };
  }

  /** Re-decide the transfers still open, now that balances and remembered payers have changed. */
  private async rematch(termId: string): Promise<void> {
    await this.matchQueue.add(
      'match',
      {
        schoolId: requireSchoolId(),
        termId,
        fromScratch: false,
        userId: currentContext()?.userId ?? null,
      },
      { removeOnComplete: 100, removeOnFail: 500 },
    );
  }
}
