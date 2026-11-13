import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  runMatchingSchema,
  transferIdSchema,
  transferListQuerySchema,
  type MatchRunSummary,
  type TransferDetail,
  type TransferList,
} from '@feewise/shared';
import { currentContext } from '../../core/request-context';
import { Allow, SchoolScoped } from '../../core/tenant/school-access.guard';
import { parseInput } from '../../core/validation';
import { MatchService } from './match.service';
import { TransfersService } from './transfers.service';

@Controller('schools/:schoolSlug')
@SchoolScoped()
export class MatchingController {
  constructor(
    private readonly matching: MatchService,
    private readonly transfers: TransfersService,
  ) {}

  @Post('matching/run')
  @Allow('OPERATOR')
  @HttpCode(202)
  run(@Body() body: unknown): Promise<{ queued: boolean }> {
    const { fromScratch } = parseInput(runMatchingSchema, body ?? {});
    // Re-matching from scratch recomputes every decision the engine made: operators only (PLAN.md §6).
    if (fromScratch && currentContext()?.role !== 'OPERATOR')
      throw new ForbiddenException('Only operators can re-match a term from scratch.');
    return this.matching.request({ fromScratch });
  }

  @Get('matching/runs')
  runs(): Promise<MatchRunSummary[]> {
    return this.matching.latestRuns();
  }

  @Get('transfers')
  list(@Query() query: unknown): Promise<TransferList> {
    return this.transfers.list(parseInput(transferListQuerySchema, query));
  }

  @Get('transfers/:transferId')
  detail(@Param('transferId') transferId: string): Promise<TransferDetail> {
    return this.transfers.detail(parseInput(transferIdSchema, transferId));
  }
}
