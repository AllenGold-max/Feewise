import { statementToXlsx, type BrookfieldFixture } from '@feewise/fixtures';
import type { PrismaClient } from '@prisma/client';
import { AuditService } from '../core/audit/audit.service';
import { LocalDiskBlobStore } from '../core/files/blob-store';
import { FileStore } from '../core/files/file-store';
import type { PrismaService } from '../core/prisma.service';
import { runWithContext } from '../core/request-context';
import { createTenantClient } from '../core/tenant/tenant-db';
import { StatementImportService } from '../modules/imports/statement-import.service';
import { StatementImporter } from '../modules/imports/statement-importer';
import { MatchService } from '../modules/matching/match.service';

export type DemoStatementSeedResult =
  | { status: 'created'; credits: number; matched: number; toConfirm: number }
  | { status: 'already-populated' | 'no-open-term' };

export async function seedBrookfieldStatement(
  prisma: PrismaClient,
  input: {
    schoolId: string;
    fixture: BrookfieldFixture;
    fileStorageDir: string;
    fileMasterKey: Buffer;
  },
): Promise<DemoStatementSeedResult> {
  const term = await prisma.term.findFirst({
    where: {
      schoolId: input.schoolId,
      session: input.fixture.term.session,
      name: input.fixture.term.name,
      status: 'OPEN',
    },
    select: { id: true },
  });
  if (!term) return { status: 'no-open-term' };

  const [importCount, transactionCount] = await Promise.all([
    prisma.statementImport.count({ where: { schoolId: input.schoolId, termId: term.id } }),
    prisma.transaction.count({ where: { schoolId: input.schoolId, termId: term.id } }),
  ]);
  if (importCount > 0 || transactionCount > 0) return { status: 'already-populated' };

  const db = createTenantClient(prisma);
  const audit = new AuditService(prisma as unknown as PrismaService);
  const files = new FileStore(
    db,
    new LocalDiskBlobStore(input.fileStorageDir),
    input.fileMasterKey,
  );
  const noQueue = { add: async () => undefined };
  const imports = new StatementImportService(db, files, audit, noQueue);
  const importer = new StatementImporter(db, files, audit);
  const matching = new MatchService(db, audit, noQueue);

  return runWithContext(
    {
      requestId: 'seed-brookfield-demo-statement',
      userId: null,
      role: 'OPERATOR',
      schoolId: input.schoolId,
      platformRole: null,
    },
    async () => {
      const detail = await imports.upload(
        await statementToXlsx(input.fixture.school.name, input.fixture.september),
      );
      if (!detail.suggestedMapping) {
        throw new Error('The Brookfield demo statement has no usable column mapping');
      }

      await imports.confirm(detail.id, {
        mapping: detail.suggestedMapping,
        bankName: 'GTBank',
        remember: true,
      });
      const imported = await importer.run(detail.id);
      if (!imported) throw new Error('The Brookfield demo statement was not imported');

      const run = await matching.run(term.id, { fromScratch: false, triggeredById: null });
      if (run.credits !== 247 || run.matched !== 240 || run.toConfirm !== 7) {
        throw new Error('The Brookfield demo statement did not match its expected results');
      }

      return {
        status: 'created',
        credits: run.credits,
        matched: run.matched,
        toConfirm: run.toConfirm,
      };
    },
  );
}
