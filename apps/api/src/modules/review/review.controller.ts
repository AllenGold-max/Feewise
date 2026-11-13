import { BullModule } from '@nestjs/bullmq';
import { Body, Controller, HttpCode, Module, Param, Post } from '@nestjs/common';
import { reviewDecisionSchema, transferIdSchema, type DecisionResult } from '@feewise/shared';
import { Allow, SchoolScoped } from '../../core/tenant/school-access.guard';
import { parseInput } from '../../core/validation';
import { QUEUES } from '../../queues';
import { ReviewService } from './review.service';

@Controller('schools/:schoolSlug/transfers/:transferId')
@SchoolScoped()
@Allow('OPERATOR', 'BURSAR')
export class ReviewController {
  constructor(private readonly review: ReviewService) {}

  @Post('decision')
  @HttpCode(200)
  decide(@Param('transferId') transferId: string, @Body() body: unknown): Promise<DecisionResult> {
    return this.review.decide(
      parseInput(transferIdSchema, transferId),
      parseInput(reviewDecisionSchema, body),
    );
  }

  @Post('reopen')
  @HttpCode(200)
  reopen(@Param('transferId') transferId: string): Promise<{ transferId: string }> {
    return this.review.reopen(parseInput(transferIdSchema, transferId));
  }
}

@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.matchTerm })],
  controllers: [ReviewController],
  providers: [ReviewService],
})
export class ReviewModule {}
