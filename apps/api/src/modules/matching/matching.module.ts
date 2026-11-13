import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { QUEUES } from '../../queues';
import { MatchProcessor } from './match.processor';
import { MatchService } from './match.service';
import { MatchingController } from './matching.controller';
import { TransfersService } from './transfers.service';

/** HTTP side: request a run, list payments with what matching decided and why. */
@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.matchTerm })],
  controllers: [MatchingController],
  providers: [MatchService, TransfersService],
})
export class MatchingModule {}

/** Worker side: runs the engine for queued terms. */
@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.matchTerm })],
  providers: [MatchService, MatchProcessor],
})
export class MatchingWorkerModule {}
