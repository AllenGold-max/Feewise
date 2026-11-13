import { BullModule } from '@nestjs/bullmq';
import { Body, Controller, Get, HttpCode, Module, Param, Post } from '@nestjs/common';
import {
  addClassSchema,
  feeItemSchema,
  moveStudentSchema,
  nextTermSchema,
  reorderClassesSchema,
  termDatesSchema,
  updateClassSchema,
  updateFeeItemSchema,
  type NextTermPreview,
  type SchoolSetup,
} from '@feewise/shared';
import { z } from 'zod';
import { Allow, SchoolScoped } from '../../core/tenant/school-access.guard';
import { parseInput } from '../../core/validation';
import { QUEUES } from '../../queues';
import { SchoolSetupService } from './school-setup.service';

const id = z.string().uuid();

/** Term dates, classes, fees, extras and the next term: the proprietor and the operator (PLAN.md §9). */
@Controller('schools/:schoolSlug/setup')
@SchoolScoped()
@Allow('OPERATOR', 'PROPRIETOR')
export class SchoolSetupController {
  constructor(private readonly setup: SchoolSetupService) {}

  @Get()
  get(): Promise<SchoolSetup> {
    return this.setup.setup();
  }

  @Post('term')
  @HttpCode(204)
  termDates(@Body() body: unknown): Promise<void> {
    return this.setup.updateTermDates(parseInput(termDatesSchema, body));
  }

  @Post('classes')
  @HttpCode(204)
  addClass(@Body() body: unknown): Promise<void> {
    return this.setup.addClass(parseInput(addClassSchema, body));
  }

  @Post('classes/order')
  @HttpCode(204)
  reorder(@Body() body: unknown): Promise<void> {
    return this.setup.reorderClasses(parseInput(reorderClassesSchema, body).classIds);
  }

  @Post('classes/:classId')
  @HttpCode(204)
  updateClass(@Param('classId') classId: string, @Body() body: unknown): Promise<void> {
    return this.setup.updateClass(parseInput(id, classId), parseInput(updateClassSchema, body));
  }

  @Post('classes/:classId/remove')
  @HttpCode(204)
  removeClass(@Param('classId') classId: string): Promise<void> {
    return this.setup.removeClass(parseInput(id, classId));
  }

  @Post('fee-items')
  @HttpCode(204)
  addFeeItem(@Body() body: unknown): Promise<void> {
    return this.setup.addFeeItem(parseInput(feeItemSchema, body));
  }

  @Post('fee-items/:feeItemId')
  @HttpCode(204)
  updateFeeItem(@Param('feeItemId') feeItemId: string, @Body() body: unknown): Promise<void> {
    return this.setup.updateFeeItem(
      parseInput(id, feeItemId),
      parseInput(updateFeeItemSchema, body),
    );
  }

  @Post('fee-items/:feeItemId/remove')
  @HttpCode(204)
  removeFeeItem(@Param('feeItemId') feeItemId: string): Promise<void> {
    return this.setup.removeFeeItem(parseInput(id, feeItemId));
  }

  @Post('next-term/preview')
  @HttpCode(200)
  previewNextTerm(@Body() body: unknown): Promise<NextTermPreview> {
    return this.setup.previewNextTerm(parseInput(nextTermSchema, body));
  }

  @Post('next-term')
  @HttpCode(200)
  startNextTerm(@Body() body: unknown): Promise<{ label: string }> {
    return this.setup.startNextTerm(parseInput(nextTermSchema, body));
  }
}

/** Day-to-day changes to a student: the bursar does these too. */
@Controller('schools/:schoolSlug/students/:studentId')
@SchoolScoped()
@Allow('OPERATOR', 'PROPRIETOR', 'BURSAR')
export class StudentChangesController {
  constructor(private readonly setup: SchoolSetupService) {}

  @Post('move')
  @HttpCode(204)
  move(@Param('studentId') studentId: string, @Body() body: unknown): Promise<void> {
    return this.setup.moveStudent(
      parseInput(id, studentId),
      parseInput(moveStudentSchema, body).classId,
    );
  }

  @Post('withdraw')
  @HttpCode(204)
  withdraw(@Param('studentId') studentId: string): Promise<void> {
    return this.setup.setStudentStatus(parseInput(id, studentId), 'WITHDRAWN');
  }

  @Post('reinstate')
  @HttpCode(204)
  reinstate(@Param('studentId') studentId: string): Promise<void> {
    return this.setup.setStudentStatus(parseInput(id, studentId), 'ACTIVE');
  }
}

@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.matchTerm })],
  controllers: [SchoolSetupController, StudentChangesController],
  providers: [SchoolSetupService],
})
export class SchoolSetupModule {}
