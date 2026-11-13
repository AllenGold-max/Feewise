import { BullModule } from '@nestjs/bullmq';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  confirmRosterImportSchema,
  importIdSchema,
  previewRosterImportSchema,
  type RosterImportDetail,
  type RosterImportSummary,
  type RosterPreview,
} from '@feewise/shared';
import { Allow, SchoolScoped } from '../../core/tenant/school-access.guard';
import { parseInput } from '../../core/validation';
import { QUEUES } from '../../queues';
import { RosterImportProcessor } from './roster-import.processor';
import { RosterImporter } from './roster-importer';
import { MAX_ROSTER_BYTES, RosterImportService } from './roster-import.service';

// Multer keeps the upload in memory (no disk storage configured), so the file is never written unencrypted.
type UploadedList = { buffer: Buffer; size: number } | undefined;

/** Onboarding a school's students is an operator's job (PLAN.md §9). */
@Controller('schools/:schoolSlug/roster-imports')
@SchoolScoped()
@Allow('OPERATOR')
export class RosterImportController {
  constructor(private readonly imports: RosterImportService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_ROSTER_BYTES, files: 1 } }))
  upload(@UploadedFile() file: UploadedList): Promise<RosterImportDetail> {
    if (!file) throw new BadRequestException('Choose a student list to upload.');
    return this.imports.upload(file.buffer);
  }

  @Get()
  list(): Promise<RosterImportSummary[]> {
    return this.imports.list();
  }

  @Get(':importId/status')
  status(@Param('importId') importId: string): Promise<RosterImportSummary> {
    return this.imports.status(parseInput(importIdSchema, importId));
  }

  @Get(':importId')
  detail(@Param('importId') importId: string): Promise<RosterImportDetail> {
    return this.imports.detail(parseInput(importIdSchema, importId));
  }

  @Post(':importId/preview')
  @HttpCode(200)
  preview(@Param('importId') importId: string, @Body() body: unknown): Promise<RosterPreview> {
    const { mapping, groupByPhone } = parseInput(previewRosterImportSchema, body);
    return this.imports.preview(parseInput(importIdSchema, importId), mapping, groupByPhone);
  }

  @Post(':importId/confirm')
  @HttpCode(200)
  confirm(
    @Param('importId') importId: string,
    @Body() body: unknown,
  ): Promise<RosterImportSummary> {
    return this.imports.confirm(
      parseInput(importIdSchema, importId),
      parseInput(confirmRosterImportSchema, body),
    );
  }
}

/** HTTP side: upload, map, preview, confirm. */
@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.importRoster })],
  controllers: [RosterImportController],
  providers: [RosterImportService],
})
export class RosterImportModule {}

/** Worker side: runs queued student lists, then queues matching. */
@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.importRoster }, { name: QUEUES.matchTerm })],
  providers: [RosterImporter, RosterImportProcessor],
})
export class RosterImportWorkerModule {}
