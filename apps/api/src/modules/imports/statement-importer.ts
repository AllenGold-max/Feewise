import { Inject, Injectable } from '@nestjs/common';
import { addDays, fromDbDate, statementMappingSchema, toDbDate, toDbKobo } from '@feewise/shared';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../../core/audit/audit.service';
import { FileStore } from '../../core/files/file-store';
import { requireSchoolId } from '../../core/request-context';
import { TENANT_DB, type TenantDb } from '../../core/tenant/tenant-db';
import { fingerprintCredits } from './fingerprint';
import { readTable } from './reading/readers';
import { applyMapping } from './statement-mapping';

export type ImportOutcome = {
  termId: string;
  credits: number;
  duplicates: number;
  debits: number;
  skippedRows: number;
} | null;

/**
 * Runs a confirmed statement import (the `import-statement` job). Reads the file again and applies the exact mapping
 * the bursar confirmed, so the result matches the preview. Credits only: debits are counted and dropped.
 * Safe to run twice: fingerprints stop a credit being stored twice.
 */
@Injectable()
export class StatementImporter {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    private readonly files: FileStore,
    private readonly audit: AuditService,
  ) {}

  /** Returns null when there's nothing to do (unknown import, or already finished). */
  async run(importId: string): Promise<ImportOutcome> {
    const imp = await this.db.statementImport.findUnique({ where: { id: importId } });
    if (!imp || (imp.status !== 'QUEUED' && imp.status !== 'PROCESSING')) return null;
    await this.db.statementImport.update({ where: { id: imp.id }, data: { status: 'PROCESSING' } });

    try {
      const mapping = statementMappingSchema.parse(imp.mappingUsed);
      if (!imp.fileId) throw new Error('Statement file missing');
      const result = applyMapping(await readTable(await this.files.get(imp.fileId)), mapping);
      const prints = fingerprintCredits(result.credits);
      const schoolId = requireSchoolId();

      const { count } = await this.db.transaction.createMany({
        data: result.credits.map((c, i) => ({
          schoolId,
          termId: imp.termId,
          importId: imp.id,
          postedAt: c.postedAt ? new Date(c.postedAt) : null,
          valueDate: toDbDate(c.valueDate),
          amountKobo: toDbKobo(c.amountKobo),
          narration: c.narration,
          senderName: c.senderName,
          reference: c.reference,
          channel: c.channel,
          fingerprint: prints[i]!,
        })),
        skipDuplicates: true,
      });

      const outcome = {
        credits: count,
        duplicates: result.credits.length - count,
        debits: result.debitCount,
        skippedRows: result.skipped.reduce((n, s) => n + s.count, 0),
      };
      await this.db.statementImport.update({
        where: { id: imp.id },
        data: {
          status: 'DONE',
          creditsCount: outcome.credits,
          duplicatesSkipped: outcome.duplicates,
          debitsSkipped: outcome.debits,
          skippedRows: result.skipped as unknown as Prisma.InputJsonValue,
          periodStart: result.periodStart ? toDbDate(result.periodStart) : null,
          periodEnd: result.periodEnd ? toDbDate(result.periodEnd) : null,
          finishedAt: new Date(),
        },
      });
      // Retention (PLAN.md §2.6): the uploaded file goes 12 months after the term ends; the transactions stay.
      const term = await this.db.term.findUniqueOrThrow({
        where: { id: imp.termId },
        select: { endsOn: true },
      });
      await this.db.storedFile.update({
        where: { id: imp.fileId },
        data: { deleteAfter: toDbDate(addDays(fromDbDate(term.endsOn), 365)) },
      });
      await this.audit.record({
        action: 'statement.import',
        entityType: 'StatementImport',
        entityId: imp.id,
        meta: outcome,
      });
      return { termId: imp.termId, ...outcome };
    } catch (error) {
      await this.db.statementImport.update({
        where: { id: imp.id },
        data: { status: 'FAILED', errorCode: 'IMPORT_FAILED', finishedAt: new Date() },
      });
      throw error;
    }
  }
}
