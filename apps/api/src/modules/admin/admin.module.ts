import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { QUEUES } from '../../queues';
import { AdminController } from './admin.controller';
import { PurgeSchoolProcessor, RetentionProcessor } from './admin.processors';
import { AuditLogService } from './audit-log.service';
import { RetentionService } from './retention.service';
import { SchoolDeletionService } from './school-deletion.service';

/** HTTP side: the audit log, and asking for / confirming "delete everything". */
@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.purgeSchool })],
  controllers: [AdminController],
  providers: [AuditLogService, SchoolDeletionService],
})
export class AdminModule {}

/** Worker side: deleting a school, and the daily retention clean-up. */
@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.purgeSchool }, { name: QUEUES.retention })],
  providers: [SchoolDeletionService, RetentionService, PurgeSchoolProcessor, RetentionProcessor],
})
export class AdminWorkerModule {}
