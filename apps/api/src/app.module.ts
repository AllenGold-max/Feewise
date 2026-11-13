import { type MiddlewareConsumer, Module, type NestModule, RequestMethod } from '@nestjs/common';
import { CoreModule } from './core/core.module';
import { QueueModule } from './core/queue.module';
import { RequestContextMiddleware } from './core/request-context.middleware';
import { AdminModule, AdminWorkerModule } from './modules/admin/admin.module';
import { AuthModule } from './modules/auth/auth.controller';
import { HealthModule } from './modules/health/health.module';
import { ImportsModule, ImportsWorkerModule } from './modules/imports/imports.module';
import { ManualPaymentsModule } from './modules/manual-payments/manual-payments.controller';
import { MatchingModule, MatchingWorkerModule } from './modules/matching/matching.module';
import { PeopleModule } from './modules/people/people.controller';
import { PlatformModule } from './modules/platform/platform.module';
import { ReportsModule, ReportsWorkerModule } from './modules/reports/reports.module';
import { ReviewModule } from './modules/review/review.controller';
import {
  RosterImportModule,
  RosterImportWorkerModule,
} from './modules/roster-import/roster-import.controller';
import { RosterModule } from './modules/roster/roster.controller';
import { SchoolSetupModule } from './modules/school-setup/school-setup.controller';
import { SchoolsModule } from './modules/schools/schools.controller';

// Development on a small machine: run the job processors inside the API instead of a separate worker (PLAN.md §1).
// Read directly from process.env because module lists are fixed before Nest builds the app.
const inProcessWorkers =
  process.env.RUN_WORKER_IN_API === 'true'
    ? [
        ImportsWorkerModule,
        MatchingWorkerModule,
        ReportsWorkerModule,
        AdminWorkerModule,
        RosterImportWorkerModule,
      ]
    : [];

@Module({
  imports: [
    CoreModule,
    QueueModule,
    HealthModule,
    AuthModule,
    SchoolsModule,
    PeopleModule,
    PlatformModule,
    RosterImportModule,
    SchoolSetupModule,
    AdminModule,
    RosterModule,
    ImportsModule,
    MatchingModule,
    ManualPaymentsModule,
    ReviewModule,
    ReportsModule,
    ...inProcessWorkers,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(RequestContextMiddleware)
      .forRoutes({ path: '{*splat}', method: RequestMethod.ALL });
  }
}
