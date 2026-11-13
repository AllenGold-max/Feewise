import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  confirmStatementImportSchema,
  importIdSchema,
  previewStatementImportSchema,
  type ImportDetail,
  type ImportPreview,
  type ImportSummary,
} from '@feewise/shared';
import { Allow, SchoolScoped } from '../../core/tenant/school-access.guard';
import { parseInput } from '../../core/validation';
import { MAX_STATEMENT_BYTES, StatementImportService } from './statement-import.service';

// Multer keeps the upload in memory (no disk storage configured), so the file is never written unencrypted.
type UploadedStatement = { buffer: Buffer; size: number } | undefined;

@Controller('schools/:schoolSlug')
@SchoolScoped()
export class StatementsController {
  constructor(private readonly imports: StatementImportService) {}

  @Post('statements')
  @Allow('OPERATOR', 'BURSAR')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_STATEMENT_BYTES, files: 1 } }))
  upload(@UploadedFile() file: UploadedStatement): Promise<ImportDetail> {
    if (!file) throw new BadRequestException('Choose a statement file to upload.');
    return this.imports.upload(file.buffer);
  }

  @Get('statements')
  list(): Promise<ImportSummary[]> {
    return this.imports.list();
  }

  @Get('statements/:importId/status')
  status(@Param('importId') importId: string): Promise<ImportSummary> {
    return this.imports.status(parseInput(importIdSchema, importId));
  }

  @Get('statements/:importId')
  detail(@Param('importId') importId: string): Promise<ImportDetail> {
    return this.imports.detail(parseInput(importIdSchema, importId));
  }

  @Post('statements/:importId/preview')
  @Allow('OPERATOR', 'BURSAR')
  @HttpCode(200)
  preview(@Param('importId') importId: string, @Body() body: unknown): Promise<ImportPreview> {
    const { mapping } = parseInput(previewStatementImportSchema, body);
    return this.imports.preview(parseInput(importIdSchema, importId), mapping);
  }

  @Post('statements/:importId/confirm')
  @Allow('OPERATOR', 'BURSAR')
  @HttpCode(200)
  confirm(@Param('importId') importId: string, @Body() body: unknown): Promise<ImportSummary> {
    return this.imports.confirm(
      parseInput(importIdSchema, importId),
      parseInput(confirmStatementImportSchema, body),
    );
  }
}
