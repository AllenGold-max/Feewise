import { Module } from '@nestjs/common';
import { CoreModule } from './core/core.module';
import { QueueModule } from './core/queue.module';
import { AdminWorkerModule } from './modules/admin/admin.module';
import { ImportsWorkerModule } from './modules/imports/imports.module';
import { MatchingWorkerModule } from './modules/matching/matching.module';
import { ReportsWorkerModule } from './modules/reports/reports.module';
import { RosterImportWorkerModule } from './modules/roster-import/roster-import.controller';

// Queue processors register here. (In development they can run inside the API instead: RUN_WORKER_IN_API=true.)
@Module({
  imports: [
    CoreModule,
    QueueModule,
    ImportsWorkerModule,
    MatchingWorkerModule,
    ReportsWorkerModule,
    AdminWorkerModule,
    RosterImportWorkerModule,
  ],
})
export class WorkerModule {}
