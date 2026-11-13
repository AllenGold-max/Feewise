import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { z } from 'zod';
import { runWithContext } from '../../core/request-context';
import { QUEUES } from '../../queues';
import type { MatchQueue } from '../matching/match.service';
import { StatementImporter } from './statement-importer';

const jobSchema = z.object({
  importId: z.string().uuid(),
  schoolId: z.string().uuid(),
  userId: z.string().uuid().nullable(),
});

@Processor(QUEUES.importStatement)
export class StatementImportProcessor extends WorkerHost {
  private readonly logger = new Logger(StatementImportProcessor.name);

  constructor(
    private readonly importer: StatementImporter,
    @InjectQueue(QUEUES.matchTerm) private readonly matchQueue: MatchQueue,
  ) {
    super();
  }

  async process(job: Job<unknown>): Promise<void> {
    const { importId, schoolId, userId } = jobSchema.parse(job.data);
    // Jobs carry IDs only; the school comes from the payload, never from the file.
    const context = {
      requestId: `job-${job.id}`,
      userId,
      role: null,
      schoolId,
      platformRole: null,
    };
    try {
      const outcome = await runWithContext(context, async () => await this.importer.run(importId));
      this.logger.log({ importId, ...outcome }, 'statement import done');
      // New payments are matched straight away.
      if (outcome && outcome.credits > 0) {
        await this.matchQueue.add(
          'match',
          { schoolId, termId: outcome.termId, fromScratch: false, userId },
          { removeOnComplete: 100, removeOnFail: 500 },
        );
      }
    } catch (err) {
      this.logger.error({ importId, err }, 'statement import failed');
      throw err;
    }
  }
}
