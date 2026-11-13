import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { z } from 'zod';
import { QUEUES } from '../../queues';
import { RetentionService } from './retention.service';
import { SchoolDeletionService } from './school-deletion.service';

const purgeSchema = z.object({ schoolId: z.string().uuid(), userId: z.string().uuid().nullable() });

@Processor(QUEUES.purgeSchool)
export class PurgeSchoolProcessor extends WorkerHost {
  private readonly logger = new Logger(PurgeSchoolProcessor.name);

  constructor(private readonly deletion: SchoolDeletionService) {
    super();
  }

  async process(job: Job<unknown>): Promise<void> {
    const { schoolId, userId } = purgeSchema.parse(job.data);
    try {
      await this.deletion.purge(schoolId, userId);
      this.logger.log({ schoolId }, 'school deleted');
    } catch (err) {
      this.logger.error({ schoolId, err }, 'school deletion failed');
      throw err;
    }
  }
}

/** Runs once a day at 03:00 Lagos time. */
@Processor(QUEUES.retention)
export class RetentionProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(RetentionProcessor.name);

  constructor(
    private readonly retention: RetentionService,
    @InjectQueue(QUEUES.retention) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(
      'daily-retention',
      { pattern: '0 3 * * *', tz: 'Africa/Lagos' },
      { name: 'retention' },
    );
  }

  async process(): Promise<void> {
    const { files } = await this.retention.run();
    this.logger.log({ files }, 'retention done');
  }
}
