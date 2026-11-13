import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { QUEUES } from '../../queues';
import { ReportProcessor } from './report.processor';
import { ReportDataLoader } from './report-data';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

/** HTTP side: request reports, download them, see who owes, copy reminders. */
@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.generateReport })],
  controllers: [ReportsController],
  providers: [ReportsService, ReportDataLoader],
})
export class ReportsModule {}

/** Worker side: draws the PDF and XLSX for queued reports. */
@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.generateReport })],
  providers: [ReportsService, ReportDataLoader, ReportProcessor],
})
export class ReportsWorkerModule {}
