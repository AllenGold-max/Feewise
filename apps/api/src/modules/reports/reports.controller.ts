import { Body, Controller, Get, Param, Post, Res, StreamableFile } from '@nestjs/common';
import {
  generateReportSchema,
  reportIdSchema,
  type DebtorList,
  type Reminder,
  type ReportDetail,
  type ReportListItem,
} from '@feewise/shared';
import { Allow, SchoolScoped } from '../../core/tenant/school-access.guard';
import { parseInput } from '../../core/validation';
import { ReportsService, type ReportFile } from './reports.service';

// Only the bit of Express's response the downloads use; headers must be set before Nest streams the body.
type Response = { set(headers: Record<string, string>): unknown };

@Controller('schools/:schoolSlug')
@SchoolScoped()
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post('reports')
  request(@Body() body: unknown): Promise<ReportListItem> {
    return this.reports.request(parseInput(generateReportSchema, body ?? {}));
  }

  @Get('reports')
  list(): Promise<ReportListItem[]> {
    return this.reports.list();
  }

  @Get('reports/:reportId/status')
  status(@Param('reportId') reportId: string): Promise<ReportListItem> {
    return this.reports.status(parseInput(reportIdSchema, reportId));
  }

  @Get('reports/:reportId')
  detail(@Param('reportId') reportId: string): Promise<ReportDetail> {
    return this.reports.detail(parseInput(reportIdSchema, reportId));
  }

  @Get('reports/:reportId/pdf')
  async pdf(
    @Param('reportId') reportId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return send(res, await this.reports.download(parseInput(reportIdSchema, reportId), 'pdf'));
  }

  // Full phone numbers: school staff only, never Feewise operators (PLAN.md §9).
  @Get('reports/:reportId/xlsx')
  @Allow('PROPRIETOR', 'BURSAR')
  async xlsx(
    @Param('reportId') reportId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return send(res, await this.reports.download(parseInput(reportIdSchema, reportId), 'xlsx'));
  }

  @Get('debtors')
  debtors(): Promise<DebtorList> {
    return this.reports.debtors();
  }

  // The WhatsApp links carry full phone numbers: school staff only.
  @Get('reminders')
  @Allow('PROPRIETOR', 'BURSAR')
  reminders(): Promise<Reminder[]> {
    return this.reports.reminders();
  }
}

function send(res: Response, file: ReportFile): StreamableFile {
  const ascii = file.fileName.replace(/[^A-Za-z0-9 .-]/g, '');
  res.set({
    'Content-Type': file.mimeType,
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    // Personal data: never kept in shared caches.
    'Cache-Control': 'no-store',
  });
  return new StreamableFile(file.data);
}
