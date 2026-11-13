import { Controller, Get, Module, Param, Query } from '@nestjs/common';
import {
  studentIdSchema,
  studentListQuerySchema,
  type FeeSchedule,
  type SchoolOverview,
  type StudentDetail,
  type StudentList,
} from '@feewise/shared';
import { SchoolScoped } from '../../core/tenant/school-access.guard';
import { parseInput } from '../../core/validation';
import { RosterService } from './roster.service';

@Controller('schools/:schoolSlug')
@SchoolScoped()
export class RosterController {
  constructor(private readonly roster: RosterService) {}

  @Get('overview')
  overview(): Promise<SchoolOverview> {
    return this.roster.overview();
  }

  @Get('fees')
  fees(): Promise<FeeSchedule> {
    return this.roster.feeSchedule();
  }

  @Get('students')
  students(@Query() query: unknown): Promise<StudentList> {
    return this.roster.students(parseInput(studentListQuerySchema, query));
  }

  @Get('students/:studentId')
  student(@Param('studentId') studentId: string): Promise<StudentDetail> {
    return this.roster.student(parseInput(studentIdSchema, studentId));
  }
}

@Module({ controllers: [RosterController], providers: [RosterService] })
export class RosterModule {}
