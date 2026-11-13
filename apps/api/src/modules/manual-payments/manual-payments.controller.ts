import { BullModule } from '@nestjs/bullmq';
import { Body, Controller, HttpCode, Module, Param, Post } from '@nestjs/common';
import { recordPaymentSchema, type RecordedPayment } from '@feewise/shared';
import { z } from 'zod';
import { Allow, SchoolScoped } from '../../core/tenant/school-access.guard';
import { parseInput } from '../../core/validation';
import { QUEUES } from '../../queues';
import { ManualPaymentsService } from './manual-payments.service';

/**
 * Cash and POS payments are the school's own money records: the proprietor and the bursar record them. Feewise
 * operators don't (PLAN.md §9).
 */
@Controller('schools/:schoolSlug/manual-payments')
@SchoolScoped()
@Allow('PROPRIETOR', 'BURSAR')
export class ManualPaymentsController {
  constructor(private readonly payments: ManualPaymentsService) {}

  @Post()
  @HttpCode(201)
  record(@Body() body: unknown): Promise<RecordedPayment> {
    return this.payments.record(parseInput(recordPaymentSchema, body));
  }

  @Post(':transferId/remove')
  @HttpCode(204)
  remove(@Param('transferId') transferId: string): Promise<void> {
    return this.payments.remove(parseInput(z.string().uuid(), transferId));
  }
}

@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.matchTerm })],
  controllers: [ManualPaymentsController],
  providers: [ManualPaymentsService],
})
export class ManualPaymentsModule {}
