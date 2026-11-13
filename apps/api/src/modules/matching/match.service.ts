import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import { ENGINE_VERSION, reconcile } from '@feewise/matching';
import { fromDbKobo, toDbKobo, type MatchRunSummary } from '@feewise/shared';
import type { MatchRun, Prisma } from '@prisma/client';
import { AuditService } from '../../core/audit/audit.service';
import { currentContext, requireSchoolId } from '../../core/request-context';
import { TENANT_DB, tenantTransaction, type TenantDb } from '../../core/tenant/tenant-db';
import { QUEUES } from '../../queues';
import {
  buildEngineInput,
  enrolmentForMatching,
  transactionForMatching,
  type MatchData,
} from './match-input';

export type MatchTermJob = {
  schoolId: string;
  termId: string;
  fromScratch: boolean;
  userId: string | null;
};
export type MatchQueue = {
  add(
    name: string,
    data: MatchTermJob,
    options?: { removeOnComplete?: number; removeOnFail?: number },
  ): Promise<unknown>;
};

const json = (value: unknown) => value as Prisma.InputJsonValue;

/**
 * Runs the engine over a term and stores what it decided. Only new and still-open transfers are decided; people's
 * decisions are never touched, and auto-matches from earlier runs are kept unless an operator re-matches from scratch.
 */
@Injectable()
export class MatchService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    private readonly audit: AuditService,
    @InjectQueue(QUEUES.matchTerm) private readonly queue: MatchQueue,
  ) {}

  /** Queues a run for the current term (IDs only in the job). */
  async request(options: { fromScratch: boolean }): Promise<{ queued: boolean }> {
    const term = await this.db.term.findFirst({
      where: { status: 'OPEN' },
      orderBy: { startsOn: 'desc' },
    });
    if (!term) return { queued: false };
    await this.queue.add(
      'match',
      {
        schoolId: requireSchoolId(),
        termId: term.id,
        fromScratch: options.fromScratch,
        userId: currentContext()?.userId ?? null,
      },
      { removeOnComplete: 100, removeOnFail: 500 },
    );
    await this.audit.record({
      action: 'matching.request',
      entityType: 'Term',
      entityId: term.id,
      meta: { fromScratch: options.fromScratch },
    });
    return { queued: true };
  }

  async latestRuns(): Promise<MatchRunSummary[]> {
    const runs = await this.db.matchRun.findMany({ orderBy: { startedAt: 'desc' }, take: 5 });
    return runs.map(summarise);
  }

  async run(
    termId: string,
    options: { fromScratch: boolean; triggeredById: string | null },
  ): Promise<MatchRunSummary> {
    const schoolId = requireSchoolId();
    const run = await this.db.matchRun.create({
      data: {
        schoolId,
        termId,
        engineVersion: ENGINE_VERSION,
        status: 'RUNNING',
        fromScratch: options.fromScratch,
        triggeredById: options.triggeredById,
      },
    });

    try {
      if (options.fromScratch) await this.forgetEngineDecisions(termId);
      const result = reconcile(buildEngineInput(await this.load(termId)));
      const openIds = result.outcomes.map((o) => o.creditId);

      await tenantTransaction(
        this.db,
        async (tx) => {
          // Open transfers carry no allocations, but clear defensively: a transfer is re-decided as a whole.
          await tx.allocation.deleteMany({ where: { transactionId: { in: openIds } } });
          await tx.transactionOutcome.deleteMany({ where: { transactionId: { in: openIds } } });
          await tx.transactionOutcome.createMany({
            data: result.outcomes.map((o) => ({
              schoolId,
              transactionId: o.creditId,
              matchRunId: run.id,
              status: o.status,
              method: o.method,
              viaRule: o.viaRule,
              confidence: o.confidence,
              reasons: json(o.reasons),
              flags: json(o.flags),
              suggestion: o.suggestion ? json(o.suggestion) : undefined,
              engineVersion: result.engineVersion,
            })),
          });
          await tx.allocation.createMany({
            data: result.outcomes.flatMap((o) =>
              o.allocations.map((a) => ({
                schoolId,
                transactionId: o.creditId,
                enrolmentId: a.studentId,
                amountKobo: toDbKobo(a.amountKobo),
              })),
            ),
          });
        },
        { timeout: 120_000 },
      );

      const stats = {
        credits: result.outcomes.length,
        matched: result.outcomes.filter((o) => o.status === 'AUTO_MATCHED').length,
        toConfirm: result.outcomes.filter((o) => o.status === 'NEEDS_CONFIRMATION').length,
        viaRememberedPayer: result.outcomes.filter((o) => o.viaRule).length,
      };
      const done = await this.db.matchRun.update({
        where: { id: run.id },
        data: { status: 'DONE', stats, finishedAt: new Date() },
      });
      await this.audit.record({
        action: 'matching.run',
        entityType: 'MatchRun',
        entityId: run.id,
        meta: { ...stats, fromScratch: options.fromScratch },
      });
      return summarise(done);
    } catch (error) {
      await this.db.matchRun.update({
        where: { id: run.id },
        data: { status: 'FAILED', finishedAt: new Date() },
      });
      throw error;
    }
  }

  /** "Re-match from scratch": drop what the engine decided before, keep everything people decided. */
  private async forgetEngineDecisions(termId: string): Promise<void> {
    const engineMade = await this.db.transactionOutcome.findMany({
      where: { status: { in: ['AUTO_MATCHED', 'NEEDS_CONFIRMATION'] }, transaction: { termId } },
      select: { transactionId: true },
    });
    const ids = engineMade.map((o) => o.transactionId);
    await this.db.allocation.deleteMany({ where: { transactionId: { in: ids } } });
    await this.db.transactionOutcome.deleteMany({ where: { transactionId: { in: ids } } });
  }

  private async load(termId: string): Promise<MatchData> {
    const [school, classes, families, classFees, enrolments, transactions, aliases] =
      await Promise.all([
        this.db.school.findFirstOrThrow({ select: { name: true, settings: true } }),
        this.db.schoolClass.findMany({
          orderBy: { sortOrder: 'asc' },
          select: { id: true, name: true, code: true, aliases: true },
        }),
        // Stable orders (with id tie-breaks): the engine's input order decides which family is listed first in a tie.
        this.db.family.findMany({
          select: {
            id: true,
            guardians: {
              select: { fullName: true },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        this.db.classFee.findMany({ where: { termId } }),
        this.db.enrolment.findMany({
          where: { termId },
          include: enrolmentForMatching,
          orderBy: [{ schoolClass: { sortOrder: 'asc' } }, { createdAt: 'asc' }, { id: 'asc' }],
        }),
        this.db.transaction.findMany({
          where: { termId },
          include: transactionForMatching,
          orderBy: [{ valueDate: 'asc' }, { postedAt: 'asc' }, { id: 'asc' }],
        }),
        this.db.payerAlias.findMany({
          where: { disabledAt: null },
          select: { kind: true, normalisedText: true, familyId: true, studentId: true },
        }),
      ]);
    return {
      schoolName: school.name,
      settings: school.settings,
      classes,
      families,
      classFees: new Map(classFees.map((f) => [f.classId, fromDbKobo(f.amountKobo)])),
      enrolments,
      transactions,
      aliases,
    };
  }
}

function summarise(run: MatchRun): MatchRunSummary {
  const stats = (run.stats ?? {}) as { credits?: number; matched?: number; toConfirm?: number };
  return {
    id: run.id,
    status: run.status,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    credits: stats.credits ?? 0,
    matched: stats.matched ?? 0,
    toConfirm: stats.toConfirm ?? 0,
  };
}
