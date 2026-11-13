import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { z } from 'zod';
import { runWithContext } from '../../core/request-context';
import { QUEUES } from '../../queues';
import { MatchService } from './match.service';

const jobSchema = z.object({
  schoolId: z.string().uuid(),
  termId: z.string().uuid(),
  fromScratch: z.boolean(),
  userId: z.string().uuid().nullable(),
});

@Processor(QUEUES.matchTerm)
export class MatchProcessor extends WorkerHost {
  private readonly logger = new Logger(MatchProcessor.name);

  constructor(private readonly matching: MatchService) {
    super();
  }

  async process(job: Job<unknown>): Promise<void> {
    const { schoolId, termId, fromScratch, userId } = jobSchema.parse(job.data);
    const context = {
      requestId: `job-${job.id}`,
      userId,
      role: null,
      schoolId,
      platformRole: null,
    };
    try {
      const run = await runWithContext(
        context,
        async () => await this.matching.run(termId, { fromScratch, triggeredById: userId }),
      );
      this.logger.log(
        { runId: run.id, credits: run.credits, matched: run.matched, toConfirm: run.toConfirm },
        'matching done',
      );
    } catch (err) {
      this.logger.error({ termId, err }, 'matching failed');
      throw err;
    }
  }
}
