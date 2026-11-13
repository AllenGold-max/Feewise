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
  lagosToday,
  toDbDate,
  toDbKobo,
  toKobo,
  type ManualChannel,
  type RecordedPayment,
  type RecordPayment,
} from '@feewise/shared';
import { AuditService } from '../../core/audit/audit.service';
import { currentContext, requireSchoolId } from '../../core/request-context';
import { TENANT_DB, tenantTransaction, type TenantDb } from '../../core/tenant/tenant-db';
import { QUEUES } from '../../queues';
import type { MatchQueue } from '../matching/match.service';

const CHANNEL_WORD: Record<ManualChannel, string> = {
  CASH: 'Cash',
  POS: 'POS',
  OTHER: 'Other',
};

/**
 * Cash and POS payments a person records by hand (PLAN.md §11 Phase 10). They never come from a statement, so there
 * is no import behind them (`importId` is null) and no matching to do: the person says who the money is for. Like a
 * decision on a transfer, a hand-recorded payment is final for the engine, and every change is audit-logged.
 */
@Injectable()
export class ManualPaymentsService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    private readonly audit: AuditService,
    @InjectQueue(QUEUES.matchTerm) private readonly matchQueue: MatchQueue,
  ) {}

  async record(input: RecordPayment): Promise<RecordedPayment> {
    const schoolId = requireSchoolId();
    if (input.receivedOn > lagosToday()) throw new BadRequestException('That date is in the future.');

    const term = await this.db.term.findFirst({ where: { status: 'OPEN' }, orderBy: { startsOn: 'desc' } });
    if (!term) throw new BadRequestException('There’s no open term to record a payment in.');

    const studentIds = input.allocations.map((a) => a.studentId);
    const enrolments = await this.db.enrolment.findMany({
      where: { termId: term.id, studentId: { in: studentIds } },
      select: { id: true, studentId: true },
    });
    if (enrolments.length !== studentIds.length) {
      throw new BadRequestException('One of those students isn’t in a class this term.');
    }
    const enrolmentOf = new Map(enrolments.map((e) => [e.studentId, e.id]));
    const total = toKobo(input.allocations.reduce((sum, a) => sum + a.amountKobo, 0));

    const transferId = randomUUID();
    const now = new Date();
    await tenantTransaction(this.db, async (tx) => {
      await tx.transaction.create({
        data: {
          id: transferId,
          schoolId,
          termId: term.id,
          importId: null,
          recordedById: currentContext()?.userId ?? null,
          valueDate: toDbDate(input.receivedOn),
          amountKobo: toDbKobo(total),
          narration: `${CHANNEL_WORD[input.channel]} payment recorded by hand`,
          senderName: input.payerName || null,
          reference: input.reference || null,
          channel: input.channel,
          // Never collides with a statement fingerprint, which is a hash.
          fingerprint: `manual:${transferId}`,
        },
      });
      await tx.transactionOutcome.create({
        data: {
          schoolId,
          transactionId: transferId,
          status: 'CONFIRMED',
          method: null,
          confidence: 0,
          engineVersion: 'person',
          decidedById: currentContext()?.userId ?? null,
          decidedAt: now,
        },
      });
      await tx.allocation.createMany({
        data: input.allocations.map((a) => ({
          schoolId,
          transactionId: transferId,
          enrolmentId: enrolmentOf.get(a.studentId)!,
          amountKobo: toDbKobo(a.amountKobo),
        })),
      });
    });

    await this.audit.record({
      action: 'payment.record',
      entityType: 'Transaction',
      entityId: transferId,
      meta: { channel: input.channel, students: input.allocations.length },
    });
    await this.rematch(term.id);
    return { transferId };
  }

  /** Takes a hand-recorded payment back out (a mistake, or a cheque that bounced). Statement payments can't be removed. */
  async remove(transferId: string): Promise<void> {
    const transfer = await this.db.transaction.findUnique({ where: { id: transferId } });
    if (!transfer) throw new NotFoundException('We couldn’t find that payment.');
    if (transfer.importId !== null) {
      throw new ConflictException('Only payments recorded by hand can be removed. This one came from a bank statement.');
    }
    await tenantTransaction(this.db, async (tx) => {
      await tx.allocation.deleteMany({ where: { transactionId: transferId } });
      await tx.transactionOutcome.deleteMany({ where: { transactionId: transferId } });
      await tx.transaction.delete({ where: { id: transferId } });
    });
    await this.audit.record({ action: 'payment.remove', entityType: 'Transaction', entityId: transferId });
    await this.rematch(transfer.termId);
  }

  /** Balances changed, so transfers still waiting get fresh suggestions. People's decisions are never touched. */
  private async rematch(termId: string): Promise<void> {
    await this.matchQueue.add(
      'match',
      { schoolId: requireSchoolId(), termId, fromScratch: false, userId: currentContext()?.userId ?? null },
      { removeOnComplete: 100, removeOnFail: 500 },
    );
  }
}
