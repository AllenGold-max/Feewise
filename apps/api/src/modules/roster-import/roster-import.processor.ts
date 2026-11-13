import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { z } from 'zod';
import { runWithContext } from '../../core/request-context';
import { QUEUES } from '../../queues';
import type { MatchQueue } from '../matching/match.service';
import { RosterImporter } from './roster-importer';

const jobSchema = z.object({
  importId: z.string().uuid(),
  schoolId: z.string().uuid(),
  userId: z.string().uuid().nullable(),
});

@Processor(QUEUES.importRoster)
export class RosterImportProcessor extends WorkerHost {
  private readonly logger = new Logger(RosterImportProcessor.name);

  constructor(
    private readonly importer: RosterImporter,
    @InjectQueue(QUEUES.matchTerm) private readonly matchQueue: MatchQueue,
  ) {
    super();
  }

  async process(job: Job<unknown>): Promise<void> {
    const { importId, schoolId, userId } = jobSchema.parse(job.data);
    const context = {
      requestId: `job-${job.id}`,
      userId,
      role: null,
      schoolId,
      platformRole: null,
    };
    try {
      const outcome = await runWithContext(context, async () => await this.importer.run(importId));
      this.logger.log({ importId, ...outcome }, 'roster import done');
      // New students can be the ones waiting payments were for.
      if (outcome) {
        await this.matchQueue.add(
          'match',
          { schoolId, termId: outcome.termId, fromScratch: false, userId },
          { removeOnComplete: 100, removeOnFail: 500 },
        );
      }
    } catch (err) {
      this.logger.error({ importId, err }, 'roster import failed');
      throw err;
    }
  }
}
