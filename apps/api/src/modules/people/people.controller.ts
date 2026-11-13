import { Body, Controller, Get, HttpCode, Module, Param, Post } from '@nestjs/common';
import {
  approveOperatorSchema,
  createInviteSchema,
  inviteIdSchema,
  userIdSchema,
  type CreatedInvite,
  type People,
} from '@feewise/shared';
import { Allow, SchoolScoped } from '../../core/tenant/school-access.guard';
import { parseInput } from '../../core/validation';
import { PeopleService } from './people.service';

/** Managing who can use the school: operators and proprietors (PLAN.md §9). */
@Controller('schools/:schoolSlug/people')
@SchoolScoped()
@Allow('OPERATOR', 'PROPRIETOR')
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get()
  list(): Promise<People> {
    return this.people.list();
  }

  @Post('invites')
  invite(@Body() body: unknown): Promise<CreatedInvite> {
    return this.people.invite(parseInput(createInviteSchema, body));
  }

  @Post('invites/:inviteId/revoke')
  @HttpCode(204)
  revoke(@Param('inviteId') inviteId: string): Promise<void> {
    return this.people.revokeInvite(parseInput(inviteIdSchema, inviteId));
  }

  // Operators' access is the school's decision: proprietors only (PLAN.md §9).
  @Post('operators/:userId/approve')
  @HttpCode(204)
  @Allow('PROPRIETOR')
  approveOperator(@Param('userId') userId: string, @Body() body: unknown): Promise<void> {
    return this.people.approveOperator(
      parseInput(userIdSchema, userId),
      parseInput(approveOperatorSchema, body).days,
    );
  }

  @Post('operators/:userId/decline')
  @HttpCode(204)
  @Allow('PROPRIETOR')
  declineOperator(@Param('userId') userId: string): Promise<void> {
    return this.people.endOperatorAccess(parseInput(userIdSchema, userId), 'DECLINED');
  }

  @Post('operators/:userId/remove')
  @HttpCode(204)
  @Allow('PROPRIETOR')
  removeOperator(@Param('userId') userId: string): Promise<void> {
    return this.people.endOperatorAccess(parseInput(userIdSchema, userId), 'REMOVED');
  }

  @Post(':userId/remove')
  @HttpCode(204)
  remove(@Param('userId') userId: string): Promise<void> {
    return this.people.remove(parseInput(userIdSchema, userId));
  }
}

@Module({ controllers: [PeopleController], providers: [PeopleService] })
export class PeopleModule {}
