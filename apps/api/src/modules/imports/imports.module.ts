import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { QUEUES } from '../../queues';
import { StatementImportProcessor } from './statement-import.processor';
import { StatementImportService } from './statement-import.service';
import { StatementImporter } from './statement-importer';
import { StatementsController } from './statements.controller';

/** HTTP side: upload, map, preview, confirm (which queues the job), and list payments. */
@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.importStatement })],
  controllers: [StatementsController],
  providers: [StatementImportService],
})
export class ImportsModule {}

/** Worker side: runs queued imports, then queues matching. Loaded by the worker, or by the API when RUN_WORKER_IN_API=true. */
@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.importStatement }, { name: QUEUES.matchTerm })],
  providers: [StatementImporter, StatementImportProcessor],
})
export class ImportsWorkerModule {}
