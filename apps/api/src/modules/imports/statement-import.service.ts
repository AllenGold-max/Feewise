import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import {
  addDays,
  fromDbDate,
  statementMappingSchema,
  sumKobo,
  type ConfirmStatementImport,
  type ImportDetail,
  type ImportPreview,
  type ImportSummary,
  type PreviewRow,
  type SkippedRows,
  type StatementMapping,
} from '@feewise/shared';
import type { Prisma, StatementImport } from '@prisma/client';
import { AuditService } from '../../core/audit/audit.service';
import { FileStore } from '../../core/files/file-store';
import { currentContext, requireSchoolId } from '../../core/request-context';
import { TENANT_DB, type TenantDb } from '../../core/tenant/tenant-db';
import { QUEUES } from '../../queues';
import { guessBankName } from './bank-name';
import { detectDateFormat, parseBankDate } from './reading/bank-values';
import { detectHeaderRow, headerSignature } from './reading/header-detect';
import {
  detectFileKind,
  readTable,
  UnsupportedFileError,
  type FileKind,
  type RawTable,
} from './reading/readers';
import { applyMapping, suggestMapping } from './statement-mapping';

export const MAX_STATEMENT_BYTES = 10 * 1024 * 1024;
const RETENTION_DAYS_AFTER_TERM = 365; // PLAN.md §2.6
const PREVIEW_ROWS = 20;
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type StatementImportJob = { importId: string; schoolId: string; userId: string | null };
/** The part of a BullMQ queue this service uses; a fake stands in for it in tests. */
export type ImportQueue = {
  add(
    name: string,
    data: StatementImportJob,
    options?: { jobId?: string; removeOnComplete?: number; removeOnFail?: number },
  ): Promise<unknown>;
};

const UNSUPPORTED: Record<FileKind, string> = {
  XLS: 'This is an older Excel file (.xls). Please save it as .xlsx or .csv and upload it again.',
  PDF: "PDF statements aren't supported yet. Please download the statement from your bank as Excel (.xlsx) or CSV.",
  UNKNOWN: "We couldn't read that file. Please upload the statement as Excel (.xlsx) or CSV.",
  CSV: "We couldn't read that file. Please upload the statement as Excel (.xlsx) or CSV.",
  XLSX: "We couldn't read that file. Please upload the statement as Excel (.xlsx) or CSV.",
};

@Injectable()
export class StatementImportService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    private readonly files: FileStore,
    private readonly audit: AuditService,
    @InjectQueue(QUEUES.importStatement) private readonly queue: ImportQueue,
  ) {}

  async upload(data: Buffer): Promise<ImportDetail> {
    if (data.length === 0) throw new BadRequestException('That file is empty.');
    if (data.length > MAX_STATEMENT_BYTES)
      throw new PayloadTooLargeException('That file is too big. Statements must be under 10 MB.');

    let table: RawTable;
    try {
      table = await readTable(data);
    } catch (error) {
      if (error instanceof UnsupportedFileError)
        throw new BadRequestException(UNSUPPORTED[error.kind]);
      throw error;
    }

    const term = await this.currentTerm();
    if (!term) throw new BadRequestException('Set up a term before uploading a statement.');

    const kind = detectFileKind(data);
    const headerRowIndex = detectHeaderRow(table, 'STATEMENT');
    const file = await this.files.put({
      purpose: 'STATEMENT',
      data,
      mimeType: kind === 'XLSX' ? XLSX_MIME : 'text/csv',
      deleteAfter: addDays(fromDbDate(term.endsOn), RETENTION_DAYS_AFTER_TERM),
    });
    const created = await this.db.statementImport.create({
      data: {
        schoolId: requireSchoolId(),
        termId: term.id,
        fileId: file.id,
        status: 'NEEDS_MAPPING',
        headerRowIndex,
        headerSignature:
          headerRowIndex === null ? null : headerSignature(table.rows[headerRowIndex]!),
        errorCode: headerRowIndex === null ? 'NO_HEADER' : null,
        createdById: currentContext()?.userId ?? null,
      },
    });
    await this.audit.record({
      action: 'statement.upload',
      entityType: 'StatementImport',
      entityId: created.id,
      meta: { fileId: file.id, sizeBytes: file.sizeBytes, kind },
    });
    return this.buildDetail(created, table);
  }

  async list(): Promise<ImportSummary[]> {
    const imports = await this.db.statementImport.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return imports.map(toSummary);
  }

  /** Status and counts only (no narrations), so screens can poll it without filling the audit log. */
  async status(importId: string): Promise<ImportSummary> {
    return toSummary(await this.findImport(importId));
  }

  async detail(importId: string): Promise<ImportDetail> {
    const imp = await this.findImport(importId);
    const table = imp.fileId ? await readTable(await this.files.get(imp.fileId)) : null;
    await this.audit.record({
      action: 'statement.view',
      entityType: 'StatementImport',
      entityId: imp.id,
    });
    return this.buildDetail(imp, table);
  }

  async preview(importId: string, mapping: StatementMapping): Promise<ImportPreview> {
    const imp = await this.findImport(importId);
    const table = await this.tableFor(imp);
    const result = applyMapping(table, mapping);
    await this.audit.record({
      action: 'statement.preview',
      entityType: 'StatementImport',
      entityId: imp.id,
      meta: { credits: result.credits.length, debits: result.debitCount },
    });

    const rows: PreviewRow[] = result.rows.slice(0, PREVIEW_ROWS).map((row) => {
      if (row.kind === 'CREDIT') {
        const c = row.credit;
        return {
          rowNumber: c.rowNumber,
          date: c.valueDate,
          time: row.time,
          direction: 'IN',
          amountKobo: c.amountKobo,
          narration: c.narration,
          sender: c.senderName,
          problem: null,
        };
      }
      if (row.kind === 'DEBIT') {
        return {
          rowNumber: row.rowNumber,
          date: row.valueDate,
          time: row.time,
          direction: 'OUT',
          amountKobo: row.amountKobo,
          narration: row.narration,
          sender: null,
          problem: null,
        };
      }
      return {
        rowNumber: row.rowNumber,
        date: null,
        time: null,
        direction: null,
        amountKobo: null,
        narration: row.narration,
        sender: null,
        problem: row.reason,
      };
    });

    return {
      rows,
      creditCount: result.credits.length,
      creditTotalKobo: sumKobo(result.credits.map((c) => c.amountKobo)),
      debitCount: result.debitCount,
      skipped: result.skipped,
      periodStart: result.periodStart,
      periodEnd: result.periodEnd,
      dateAmbiguous: suggestMapping(table, mapping.headerRowIndex)?.dateAmbiguous ?? false,
    };
  }

  async confirm(importId: string, input: ConfirmStatementImport): Promise<ImportSummary> {
    const imp = await this.findImport(importId);
    if (imp.status !== 'NEEDS_MAPPING')
      throw new ConflictException('This statement has already been imported.');

    const result = applyMapping(await this.tableFor(imp), input.mapping);
    if (result.credits.length === 0) {
      throw new BadRequestException(
        "We didn't find any money coming in with these columns. Check which column holds the credits.",
      );
    }

    let mappingId: string | null = null;
    if (input.remember && imp.headerSignature) {
      const schoolId = requireSchoolId();
      const fields = {
        bankName: input.bankName,
        mapping: input.mapping as unknown as Prisma.InputJsonValue,
        dateFormat: input.mapping.dateFormat,
        headerRowIndex: input.mapping.headerRowIndex,
        lastUsedAt: new Date(),
      };
      const saved = await this.db.columnMapping.upsert({
        where: {
          schoolId_kind_headerSignature: {
            schoolId,
            kind: 'STATEMENT',
            headerSignature: imp.headerSignature,
          },
        },
        create: { schoolId, kind: 'STATEMENT', headerSignature: imp.headerSignature, ...fields },
        update: fields,
      });
      mappingId = saved.id;
      await this.audit.record({
        action: 'mapping.save',
        entityType: 'ColumnMapping',
        entityId: saved.id,
        meta: { importId: imp.id },
      });
    }

    // Only one confirm can win, even if the bursar double-taps.
    const claimed = await this.db.statementImport.updateMany({
      where: { id: imp.id, status: 'NEEDS_MAPPING' },
      data: {
        status: 'QUEUED',
        mappingUsed: input.mapping as unknown as Prisma.InputJsonValue,
        bankName: input.bankName,
        mappingId,
        errorCode: null,
      },
    });
    if (claimed.count === 0)
      throw new ConflictException('This statement has already been imported.');

    await this.queue.add(
      'import',
      { importId: imp.id, schoolId: requireSchoolId(), userId: currentContext()?.userId ?? null },
      { jobId: imp.id, removeOnComplete: 100, removeOnFail: 500 },
    );
    await this.audit.record({
      action: 'statement.confirm',
      entityType: 'StatementImport',
      entityId: imp.id,
      meta: { remembered: mappingId !== null },
    });
    return toSummary(await this.findImport(imp.id));
  }

  // ─── helpers ───

  private async findImport(importId: string): Promise<StatementImport> {
    const imp = await this.db.statementImport.findUnique({ where: { id: importId } });
    if (!imp) throw new NotFoundException("We couldn't find that statement.");
    return imp;
  }

  private async tableFor(imp: StatementImport): Promise<RawTable> {
    if (!imp.fileId) throw new BadRequestException('The file for this statement has been deleted.');
    return readTable(await this.files.get(imp.fileId));
  }

  private currentTerm() {
    return this.db.term.findFirst({ where: { status: 'OPEN' }, orderBy: { startsOn: 'desc' } });
  }

  private async buildDetail(imp: StatementImport, table: RawTable | null): Promise<ImportDetail> {
    const headerIndex = imp.headerRowIndex;
    const header = table && headerIndex !== null ? (table.rows[headerIndex] ?? []) : [];
    const dataRows =
      table && headerIndex !== null
        ? table.rows.slice(headerIndex + 1).filter((r) => r.some((c) => c !== ''))
        : [];
    const columns = header.map((label, index) => ({
      index,
      label: label || `Column ${index + 1}`,
      samples: dataRows
        .map((r) => r[index] ?? '')
        .filter(Boolean)
        .slice(0, 3),
    }));

    const saved = imp.headerSignature
      ? await this.db.columnMapping.findFirst({
          where: { kind: 'STATEMENT', headerSignature: imp.headerSignature },
        })
      : null;
    const used = statementMappingSchema.safeParse(imp.mappingUsed);
    const remembered = statementMappingSchema.safeParse(saved?.mapping);
    const guessed = table && headerIndex !== null ? suggestMapping(table, headerIndex) : null;

    // A layout remembered from the bank's XLSX export also serves its CSV export, whose dates may be written
    // differently ("2026-09-01" vs "01-Sep-2026"): keep the columns, re-check the date format against this file.
    const fitDates = (mapping: StatementMapping): StatementMapping => {
      if (!table || headerIndex === null) return mapping;
      const samples = table.rows
        .slice(headerIndex + 1, headerIndex + 51)
        .map((r) => r[mapping.date] ?? '');
      const detected = detectDateFormat(samples);
      const reads = (format: StatementMapping['dateFormat']) =>
        samples.filter((s) => s.trim() && parseBankDate(s, format)).length;
      return detected && reads(detected.format) > reads(mapping.dateFormat)
        ? { ...mapping, dateFormat: detected.format }
        : mapping;
    };

    const [suggestedMapping, mappingSource] = used.success
      ? [used.data, 'REMEMBERED' as const]
      : remembered.success
        ? [fitDates(remembered.data), 'REMEMBERED' as const]
        : guessed
          ? [guessed.mapping, 'GUESSED' as const]
          : [null, 'NONE' as const];

    return {
      ...toSummary(imp),
      columns,
      headerRowIndex: headerIndex,
      suggestedMapping,
      mappingSource,
      suggestedBankName:
        imp.bankName ??
        saved?.bankName ??
        (table && headerIndex !== null ? guessBankName(table.rows.slice(0, headerIndex)) : null),
    };
  }
}

function toSummary(imp: StatementImport): ImportSummary {
  return {
    id: imp.id,
    status: imp.status,
    bankName: imp.bankName,
    uploadedAt: imp.createdAt.toISOString(),
    finishedAt: imp.finishedAt?.toISOString() ?? null,
    periodStart: imp.periodStart ? fromDbDate(imp.periodStart) : null,
    periodEnd: imp.periodEnd ? fromDbDate(imp.periodEnd) : null,
    creditsCount: imp.creditsCount,
    debitsSkipped: imp.debitsSkipped,
    duplicatesSkipped: imp.duplicatesSkipped,
    skippedRows: Array.isArray(imp.skippedRows)
      ? (imp.skippedRows as unknown as SkippedRows[])
      : [],
    errorCode: imp.errorCode,
  };
}
