import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import {
  auditQuerySchema,
  confirmSchoolNameSchema,
  type AuditPage,
  type DeleteRequest,
} from '@feewise/shared';
import { Allow, SchoolScoped } from '../../core/tenant/school-access.guard';
import { parseInput } from '../../core/validation';
import { AuditLogService } from './audit-log.service';
import { SchoolDeletionService } from './school-deletion.service';

@Controller('schools/:schoolSlug')
@SchoolScoped()
export class AdminController {
  constructor(
    private readonly auditLog: AuditLogService,
    private readonly deletion: SchoolDeletionService,
  ) {}

  // The school sees what Feewise operators did in it (PLAN.md §9).
  @Get('audit')
  @Allow('OPERATOR', 'PROPRIETOR')
  audit(@Query() query: unknown): Promise<AuditPage> {
    return this.auditLog.page(parseInput(auditQuerySchema, query));
  }

  @Get('delete-request')
  @Allow('OPERATOR', 'PROPRIETOR')
  deleteStatus(): Promise<DeleteRequest> {
    return this.deletion.status();
  }

  @Post('delete-request')
  @HttpCode(200)
  @Allow('PROPRIETOR')
  requestDelete(@Body() body: unknown): Promise<DeleteRequest> {
    return this.deletion.request(parseInput(confirmSchoolNameSchema, body).schoolName);
  }

  @Post('delete-request/cancel')
  @HttpCode(200)
  @Allow('OPERATOR', 'PROPRIETOR')
  cancelDelete(): Promise<DeleteRequest> {
    return this.deletion.cancel();
  }

  @Post('delete')
  @HttpCode(202)
  @Allow('OPERATOR')
  confirmDelete(@Body() body: unknown): Promise<{ queued: true }> {
    return this.deletion.confirm(parseInput(confirmSchoolNameSchema, body).schoolName);
  }
}
