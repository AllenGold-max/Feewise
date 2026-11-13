import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { z } from 'zod';
import { runWithContext } from '../../core/request-context';
import { QUEUES } from '../../queues';
import { ReportsService } from './reports.service';

const jobSchema = z.object({
  schoolId: z.string().uuid(),
  reportId: z.string().uuid(),
  userId: z.string().uuid().nullable(),
});

@Processor(QUEUES.generateReport)
export class ReportProcessor extends WorkerHost {
  private readonly logger = new Logger(ReportProcessor.name);

  constructor(private readonly reports: ReportsService) {
    super();
  }

  async process(job: Job<unknown>): Promise<void> {
    const { schoolId, reportId, userId } = jobSchema.parse(job.data);
    const context = {
      requestId: `job-${job.id}`,
      userId,
      role: null,
      schoolId,
      platformRole: null,
    };
    try {
      await runWithContext(context, async () => await this.reports.generate(reportId));
      this.logger.log({ reportId }, 'report ready');
    } catch (err) {
      this.logger.error({ reportId, err }, 'report failed');
      throw err;
    }
  }
}
