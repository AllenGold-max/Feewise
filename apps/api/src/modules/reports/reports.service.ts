import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  addDays,
  fromDbDate,
  lagosToday,
  reminderSettingsSchema,
  sumKobo,
  termLabel,
  toDbDate,
  type DebtorList,
  type GenerateReport,
  type Reminder,
  type ReportDetail,
  type ReportListItem,
  type ReportSnapshot,
} from '@feewise/shared';
import type { Prisma, Report } from '@prisma/client';
import { AuditService } from '../../core/audit/audit.service';
import { FileStore } from '../../core/files/file-store';
import { currentContext, requireSchoolId } from '../../core/request-context';
import { TENANT_DB, type TenantDb } from '../../core/tenant/tenant-db';
import { QUEUES } from '../../queues';
import { renderReportPdf } from './pdf/report-pdf';
import { renderReminder } from './reminder';
import { ReportDataLoader } from './report-data';
import { buildSnapshot } from './snapshot';
import { buildDebtorWorkbook } from './xlsx/debtor-xlsx';

export type GenerateReportJob = { schoolId: string; reportId: string; userId: string | null };
export type ReportQueue = {
  add(
    name: string,
    data: GenerateReportJob,
    options?: { removeOnComplete?: number; removeOnFail?: number },
  ): Promise<unknown>;
};

export type ReportFile = { data: Buffer; fileName: string; mimeType: string };

const MIME = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

/** Fee Reconciliation Reports, the live "who still owes" list and reminder messages. */
@Injectable()
export class ReportsService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantDb,
    private readonly data: ReportDataLoader,
    private readonly files: FileStore,
    private readonly audit: AuditService,
    @InjectQueue(QUEUES.generateReport) private readonly queue: ReportQueue,
  ) {}

  async request(body: GenerateReport): Promise<ReportListItem> {
    const term = await this.data.currentTerm();
    if (!term) throw new BadRequestException('There is no open term to report on yet.');
    const asOf = body.asOf ?? (await this.data.defaultAsOf(term.id));
    const nextReportOn = body.nextReportOn ?? addDays(asOf, 14);
    if (nextReportOn <= asOf)
      throw new BadRequestException('The next report date must be after the as-of date.');
    const period = (await this.data.statementPeriod(term.id, asOf)) ?? {
      start: fromDbDate(term.startsOn),
      end: asOf,
    };

    const userId = currentContext()?.userId ?? null;
    const report = await this.db.report.create({
      data: {
        schoolId: requireSchoolId(),
        termId: term.id,
        asOf: toDbDate(asOf),
        periodStart: toDbDate(period.start),
        periodEnd: toDbDate(period.end),
        nextReportOn: toDbDate(nextReportOn),
        generatedById: userId,
      },
    });
    await this.queue.add(
      'generate',
      { schoolId: report.schoolId, reportId: report.id, userId },
      { removeOnComplete: 100, removeOnFail: 500 },
    );
    await this.audit.record({
      action: 'report.request',
      entityType: 'Report',
      entityId: report.id,
    });
    return listItem(report);
  }

  async list(): Promise<ReportListItem[]> {
    const reports = await this.db.report.findMany({ orderBy: { createdAt: 'desc' }, take: 20 });
    return reports.map(listItem);
  }

  /** For polling: no personal data, so it isn't audited. */
  async status(reportId: string): Promise<ReportListItem> {
    return listItem(await this.find(reportId));
  }

  async detail(reportId: string): Promise<ReportDetail> {
    const report = await this.find(reportId);
    await this.audit.record({ action: 'report.view', entityType: 'Report', entityId: report.id });
    return { ...listItem(report), snapshot: (report.snapshot ?? null) as ReportSnapshot | null };
  }

  async download(reportId: string, kind: 'pdf' | 'xlsx'): Promise<ReportFile> {
    const report = await this.find(reportId);
    const fileId = kind === 'pdf' ? report.pdfFileId : report.xlsxFileId;
    if (report.status !== 'READY' || !fileId)
      throw new NotFoundException('That report isn’t ready yet.');
    const data = await this.files.get(fileId);
    await this.audit.record({
      action: kind === 'pdf' ? 'report.download_pdf' : 'report.download_xlsx',
      entityType: 'Report',
      entityId: report.id,
    });
    const school = await this.db.school.findFirstOrThrow({ select: { name: true } });
    const asOf = fromDbDate(report.asOf);
    const fileName =
      kind === 'pdf'
        ? `${school.name} fee report ${asOf}.pdf`
        : `${school.name} who still owes ${asOf}.xlsx`;
    return { data, fileName, mimeType: MIME[kind] };
  }

  /** Live: who owes right now, largest balance first. Masked phones only. */
  async debtors(): Promise<DebtorList> {
    const term = await this.data.currentTerm();
    const asOf = lagosToday();
    if (!term) return { asOf, termLabel: '', totalOwedKobo: sumKobo([]), items: [] };
    const { input } = await this.data.load(term, asOf, addDays(asOf, 14));
    const snapshot = buildSnapshot(input);
    await this.audit.record({
      action: 'debtors.view',
      entityType: 'Term',
      entityId: term.id,
      meta: { rows: snapshot.debtors.length },
    });
    return {
      asOf,
      termLabel: snapshot.termLabel,
      totalOwedKobo: snapshot.summary.owedKobo,
      items: snapshot.debtors,
    };
  }

  /** One message per family that still owes, ready to paste into WhatsApp. */
  async reminders(): Promise<Reminder[]> {
    const term = await this.data.currentTerm();
    if (!term) return [];
    const asOf = lagosToday();
    const [{ input, contacts, firstNames }, school] = await Promise.all([
      this.data.load(term, asOf, addDays(asOf, 14)),
      this.db.school.findFirstOrThrow({ select: { name: true, settings: true } }),
    ]);
    const settings = reminderSettingsSchema.parse(
      typeof school.settings === 'object' && school.settings !== null ? school.settings : {},
    );
    const debtors = buildSnapshot(input).debtors;

    const families = new Map<string, typeof debtors>();
    for (const d of debtors) families.set(d.familyId, [...(families.get(d.familyId) ?? []), d]);
    const reminders = [...families.entries()]
      .map(([familyId, kids]) =>
        renderReminder(
          {
            template: settings.reminderTemplate,
            schoolName: school.name,
            termName: termLabel(term.name, term.session),
            payment: settings.paymentDetails,
          },
          {
            familyId,
            guardians: contacts.get(familyId)?.guardians ?? [],
            children: kids.map((k) => firstNames.get(k.studentId) ?? k.name),
            balanceKobo: sumKobo(kids.map((k) => k.balanceKobo)),
          },
        ),
      )
      .sort((a, b) => b.balanceKobo - a.balanceKobo || a.parentName.localeCompare(b.parentName));

    // Reminders reveal full numbers (inside the WhatsApp link), so every view is audited.
    await this.audit.record({
      action: 'reminders.view',
      entityType: 'Term',
      entityId: term.id,
      meta: { families: reminders.length },
    });
    return reminders;
  }

  /** The job: snapshot → PDF + XLSX, both stored encrypted. */
  async generate(reportId: string): Promise<void> {
    const report = await this.find(reportId);
    if (report.status === 'READY') return;
    await this.db.report.update({ where: { id: report.id }, data: { status: 'GENERATING' } });
    try {
      const term = await this.db.term.findUniqueOrThrow({ where: { id: report.termId } });
      const { input, contacts } = await this.data.load(
        term,
        fromDbDate(report.asOf),
        fromDbDate(report.nextReportOn),
      );
      const snapshot = buildSnapshot(input);
      const [pdf, xlsx] = await Promise.all([
        renderReportPdf(snapshot),
        buildDebtorWorkbook(snapshot, contacts),
      ]);
      const pdfFile = await this.files.put({
        purpose: 'REPORT_PDF',
        data: pdf,
        mimeType: MIME.pdf,
      });
      const xlsxFile = await this.files.put({
        purpose: 'DEBTOR_XLSX',
        data: xlsx,
        mimeType: MIME.xlsx,
      });
      await this.db.report.update({
        where: { id: report.id },
        data: {
          status: 'READY',
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
          pdfFileId: pdfFile.id,
          xlsxFileId: xlsxFile.id,
        },
      });
    } catch (err) {
      await this.db.report.update({ where: { id: report.id }, data: { status: 'FAILED' } });
      throw err;
    }
  }

  private async find(reportId: string): Promise<Report> {
    const report = await this.db.report.findUnique({ where: { id: reportId } });
    if (!report) throw new NotFoundException('We couldn’t find that report.');
    return report;
  }
}

function listItem(r: Report): ReportListItem {
  const snapshot = r.snapshot as Pick<ReportSnapshot, 'headline'> | null;
  return {
    id: r.id,
    status: r.status,
    asOf: fromDbDate(r.asOf),
    nextReportOn: fromDbDate(r.nextReportOn),
    createdAt: r.createdAt.toISOString(),
    headline: snapshot?.headline ?? null,
    hasPdf: r.pdfFileId !== null,
    hasXlsx: r.xlsxFileId !== null,
  };
}
