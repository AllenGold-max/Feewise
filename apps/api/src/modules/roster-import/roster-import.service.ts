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
  maskPhone,
  rosterMappingSchema,
  type ConfirmRosterImport,
  type RosterImportDetail,
  type RosterImportSummary,
  type RosterMapping,
  type RosterPreview,
  type RosterPreviewRow,
  type RosterSkippedRows,
} from '@feewise/shared';
import type { Prisma, RosterImport, Term } from '@prisma/client';
import { AuditService } from '../../core/audit/audit.service';
import { FileStore } from '../../core/files/file-store';
import { currentContext, requireSchoolId } from '../../core/request-context';
import { TENANT_DB, type TenantDb } from '../../core/tenant/tenant-db';
import { QUEUES } from '../../queues';
import { detectHeaderRow, headerSignature } from '../imports/reading/header-detect';
import {
  detectFileKind,
  readTable,
  UnsupportedFileError,
  type FileKind,
  type RawTable,
} from '../imports/reading/readers';
import {
  groupFamilies,
  readRoster,
  suggestRosterMapping,
  type RosterClass,
  type RosterFeeItem,
} from './roster-mapping';
import { loadExistingStudents, matchExisting } from './roster-importer';

export const MAX_ROSTER_BYTES = 5 * 1024 * 1024;
const RETENTION_DAYS_AFTER_TERM = 365; // PLAN.md §2.6
const PREVIEW_ROWS = 20;
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type RosterImportJob = { importId: string; schoolId: string; userId: string | null };
export type RosterQueue = {
  add(
    name: string,
    data: RosterImportJob,
    options?: { jobId?: string; removeOnComplete?: number; removeOnFail?: number },
  ): Promise<unknown>;
};

const UNSUPPORTED: Record<FileKind, string> = {
  XLS: 'This is an older Excel file (.xls). Please save it as .xlsx or .csv and upload it again.',
  PDF: 'A PDF list can’t be read. Please export the student list as Excel (.xlsx) or CSV.',
  UNKNOWN: 'We couldn’t read that file. Please upload the student list as Excel (.xlsx) or CSV.',
  CSV: 'We couldn’t read that file. Please upload the student list as Excel (.xlsx) or CSV.',
  XLSX: 'We couldn’t read that file. Please upload the student list as Excel (.xlsx) or CSV.',
};

/**
 * The student list (PLAN.md §5): upload, check the columns with a preview, then a job creates or updates students,
 * parents, families and this term's enrolments. Same shape as the statement import.
 */
@Injectable()
export class RosterImportService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    private readonly files: FileStore,
    private readonly audit: AuditService,
    @InjectQueue(QUEUES.importRoster) private readonly queue: RosterQueue,
  ) {}

  async upload(data: Buffer): Promise<RosterImportDetail> {
    if (data.length === 0) throw new BadRequestException('That file is empty.');
    if (data.length > MAX_ROSTER_BYTES)
      throw new PayloadTooLargeException('That file is too big. Student lists must be under 5 MB.');
    let table: RawTable;
    try {
      table = await readTable(data);
    } catch (error) {
      if (error instanceof UnsupportedFileError)
        throw new BadRequestException(UNSUPPORTED[error.kind]);
      throw error;
    }
    const term = await this.currentTerm();
    if (!term) throw new BadRequestException('Set up a term before importing students.');

    const kind = detectFileKind(data);
    const headerRowIndex = detectHeaderRow(table, 'ROSTER');
    const file = await this.files.put({
      purpose: 'ROSTER',
      data,
      mimeType: kind === 'XLSX' ? XLSX_MIME : 'text/csv',
      deleteAfter: addDays(fromDbDate(term.endsOn), RETENTION_DAYS_AFTER_TERM),
    });
    const created = await this.db.rosterImport.create({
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
      action: 'roster.upload',
      entityType: 'RosterImport',
      entityId: created.id,
      meta: { fileId: file.id, sizeBytes: file.sizeBytes, kind },
    });
    return this.buildDetail(created, table, term);
  }

  async list(): Promise<RosterImportSummary[]> {
    return (await this.db.rosterImport.findMany({ orderBy: { createdAt: 'desc' }, take: 50 })).map(
      toSummary,
    );
  }

  /** Counts only, so screens can poll without filling the audit log. */
  async status(importId: string): Promise<RosterImportSummary> {
    return toSummary(await this.find(importId));
  }

  async detail(importId: string): Promise<RosterImportDetail> {
    const imp = await this.find(importId);
    const table = imp.fileId ? await readTable(await this.files.get(imp.fileId)) : null;
    await this.audit.record({
      action: 'roster.view',
      entityType: 'RosterImport',
      entityId: imp.id,
    });
    return this.buildDetail(imp, table, await this.termOf(imp));
  }

  async preview(
    importId: string,
    mapping: RosterMapping,
    groupByPhone = true,
  ): Promise<RosterPreview> {
    const imp = await this.find(importId);
    const context = await this.context(imp.termId);
    const read = readRoster(await this.tableFor(imp), mapping, context);
    const existing = await loadExistingStudents(this.db, imp.termId);
    const matched = read.students.filter((s) => matchExisting(existing, s)).length;
    const families = groupFamilies(read.students, { groupByPhone });
    await this.audit.record({
      action: 'roster.preview',
      entityType: 'RosterImport',
      entityId: imp.id,
      meta: { students: read.students.length },
    });

    const classNames = new Map(context.classes.map((c) => [c.id, c.name]));
    const itemNames = new Map(context.feeItems.map((f) => [f.id, f.name]));
    const rows: RosterPreviewRow[] = [
      ...read.students.map((s): RosterPreviewRow => ({
        rowNumber: s.rowNumber,
        firstName: s.firstName,
        middleName: s.middleName,
        lastName: s.lastName,
        className: classNames.get(s.classId) ?? null,
        guardians: s.guardians.map((g) => ({
          name: g.name,
          phoneMasked: g.phone ? maskPhone(g.phone) : null,
        })),
        openingBalanceKobo: s.openingBalanceKobo,
        feeItems: s.feeItemIds.map((id) => itemNames.get(id) ?? ''),
        problem: null,
      })),
      ...read.problems.map((p): RosterPreviewRow => ({
        rowNumber: p.rowNumber,
        firstName: p.cells.first,
        middleName: null,
        lastName: p.cells.last,
        className: p.cells.classText || null,
        guardians: [],
        openingBalanceKobo: 0 as RosterPreviewRow['openingBalanceKobo'],
        feeItems: [],
        problem: p.reason,
      })),
    ]
      .sort((a, b) => a.rowNumber - b.rowNumber)
      .slice(0, PREVIEW_ROWS);

    return {
      rows,
      studentCount: read.students.length,
      newStudents: read.students.length - matched,
      existingStudents: matched,
      familyCount: families.length,
      siblingFamilies: families.filter((f) => f.length > 1).length,
      siblingsBy: read.students.some((s) => s.familyCode) ? 'FAMILY_CODE' : 'PHONE',
      unknownClasses: read.unknownClasses,
      badPhones: read.badPhones,
      skipped: read.skipped,
    };
  }

  async confirm(importId: string, input: ConfirmRosterImport): Promise<RosterImportSummary> {
    const imp = await this.find(importId);
    if (imp.status !== 'NEEDS_MAPPING')
      throw new ConflictException('This student list has already been imported.');
    const read = readRoster(
      await this.tableFor(imp),
      input.mapping,
      await this.context(imp.termId),
    );
    if (read.students.length === 0)
      throw new BadRequestException(
        'No students could be read with these columns. Check the name and class columns.',
      );

    let mappingId: string | null = null;
    if (input.remember && imp.headerSignature) {
      const schoolId = requireSchoolId();
      const fields = {
        mapping: input.mapping as unknown as Prisma.InputJsonValue,
        headerRowIndex: input.mapping.headerRowIndex,
        lastUsedAt: new Date(),
      };
      const saved = await this.db.columnMapping.upsert({
        where: {
          schoolId_kind_headerSignature: {
            schoolId,
            kind: 'ROSTER',
            headerSignature: imp.headerSignature,
          },
        },
        create: { schoolId, kind: 'ROSTER', headerSignature: imp.headerSignature, ...fields },
        update: fields,
      });
      mappingId = saved.id;
    }

    const claimed = await this.db.rosterImport.updateMany({
      where: { id: imp.id, status: 'NEEDS_MAPPING' },
      data: {
        status: 'QUEUED',
        mappingUsed: input.mapping as unknown as Prisma.InputJsonValue,
        groupByPhone: input.groupByPhone,
        mappingId,
        errorCode: null,
      },
    });
    if (claimed.count === 0)
      throw new ConflictException('This student list has already been imported.');
    await this.queue.add(
      'import',
      { importId: imp.id, schoolId: requireSchoolId(), userId: currentContext()?.userId ?? null },
      { jobId: imp.id, removeOnComplete: 100, removeOnFail: 500 },
    );
    await this.audit.record({
      action: 'roster.confirm',
      entityType: 'RosterImport',
      entityId: imp.id,
      meta: { students: read.students.length, remembered: mappingId !== null },
    });
    return toSummary(await this.find(imp.id));
  }

  // ─── helpers ───

  private async find(importId: string): Promise<RosterImport> {
    const imp = await this.db.rosterImport.findUnique({ where: { id: importId } });
    if (!imp) throw new NotFoundException('We couldn’t find that student list.');
    return imp;
  }

  private async tableFor(imp: RosterImport): Promise<RawTable> {
    if (!imp.fileId)
      throw new BadRequestException('The file for this student list has been deleted.');
    return readTable(await this.files.get(imp.fileId));
  }

  private currentTerm(): Promise<Term | null> {
    return this.db.term.findFirst({ where: { status: 'OPEN' }, orderBy: { startsOn: 'desc' } });
  }

  private termOf(imp: RosterImport): Promise<Term> {
    return this.db.term.findUniqueOrThrow({ where: { id: imp.termId } });
  }

  private async context(
    termId: string,
  ): Promise<{ classes: RosterClass[]; feeItems: RosterFeeItem[] }> {
    const [classes, feeItems] = await Promise.all([
      this.db.schoolClass.findMany({
        select: { id: true, name: true, code: true, aliases: true },
        orderBy: { sortOrder: 'asc' },
      }),
      this.db.feeItem.findMany({
        where: { termId },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    return { classes, feeItems };
  }

  private async buildDetail(
    imp: RosterImport,
    table: RawTable | null,
    term: Term,
  ): Promise<RosterImportDetail> {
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

    const context = await this.context(term.id);
    const saved = imp.headerSignature
      ? await this.db.columnMapping.findFirst({
          where: { kind: 'ROSTER', headerSignature: imp.headerSignature },
        })
      : null;
    const used = rosterMappingSchema.safeParse(imp.mappingUsed);
    const remembered = rosterMappingSchema.safeParse(saved?.mapping);
    const guessed =
      table && headerIndex !== null
        ? suggestRosterMapping(table, headerIndex, context.feeItems)
        : null;
    const [suggestedMapping, mappingSource] = used.success
      ? [used.data, 'REMEMBERED' as const]
      : remembered.success
        ? [remembered.data, 'REMEMBERED' as const]
        : guessed
          ? [guessed, 'GUESSED' as const]
          : [null, 'NONE' as const];

    return {
      ...toSummary(imp),
      columns,
      headerRowIndex: headerIndex,
      suggestedMapping,
      mappingSource,
      classes: context.classes.map((c) => ({ name: c.name, code: c.code })),
      feeItems: context.feeItems,
    };
  }
}

function toSummary(imp: RosterImport): RosterImportSummary {
  return {
    id: imp.id,
    status: imp.status,
    uploadedAt: imp.createdAt.toISOString(),
    finishedAt: imp.finishedAt?.toISOString() ?? null,
    studentsCreated: imp.studentsCreated,
    studentsUpdated: imp.studentsUpdated,
    familiesCreated: imp.familiesCreated,
    skippedRows: Array.isArray(imp.skippedRows)
      ? (imp.skippedRows as unknown as RosterSkippedRows[])
      : [],
    errorCode: imp.errorCode,
  };
}
