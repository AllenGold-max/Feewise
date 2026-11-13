import { randomUUID } from 'node:crypto';
import {
  Body,
  type CanActivate,
  ConflictException,
  Controller,
  ForbiddenException,
  Inject,
  Injectable,
  HttpCode,
  Module,
  NotFoundException,
  Param,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  createSchoolSchema,
  ONBOARDING_ACCESS_DAYS,
  schoolSlugSchema,
  toDbDate,
  toDbKobo,
  type CreatedSchool,
  type CreateSchool,
} from '@feewise/shared';
import { AuditService } from '../../core/audit/audit.service';
import { newInviteToken } from '../../core/auth/invite-token';
import { ENV, type Env } from '../../core/env';
import { PrismaService } from '../../core/prisma.service';
import { currentContext } from '../../core/request-context';
import { daysFrom, operatorAccess } from '../../core/tenant/operator-access';
import { parseInput } from '../../core/validation';

/** Routes outside any school that only Feewise operators may use. */
@Injectable()
export class OperatorOnlyGuard implements CanActivate {
  canActivate(): boolean {
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException('Please sign in.');
    if (context.platformRole !== 'OPERATOR')
      throw new ForbiddenException('Only a Feewise operator can do this.');
    return true;
  }
}

/**
 * Setting up a new school in one step: the school, its first term, classes and fees, extras, payment details for
 * reminders, the creating operator's assignment, and an invite for the proprietor. The school doesn't exist yet, so
 * this uses the platform client (CLAUDE.md lists it).
 */
@Injectable()
export class PlatformSchoolsService {
  private readonly webOrigin: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(ENV) env: Env,
  ) {
    this.webOrigin = env.WEB_ORIGINS.split(',')[0]!.trim();
  }

  /**
   * An operator asks the school for access again (after it ended, or was declined or removed). Only for schools the
   * Feewise team has assigned them to; the proprietor approves it on the People page.
   */
  async requestAccess(slug: string): Promise<void> {
    const userId = currentContext()?.userId;
    if (!userId) throw new UnauthorizedException('Please sign in.');
    const assignment = await this.prisma.operatorAssignment.findFirst({
      where: { userId, school: { slug } },
      select: { id: true, schoolId: true, status: true, expiresAt: true },
    });
    if (!assignment) throw new NotFoundException('You aren’t assigned to that school.');
    const access = operatorAccess(assignment).status;
    if (access === 'ACTIVE') throw new ConflictException('You already have access to this school.');
    await this.prisma.operatorAssignment.update({
      where: { id: assignment.id },
      data: {
        status: 'PENDING',
        expiresAt: null,
        requestedAt: new Date(),
        decidedById: null,
        decidedAt: null,
      },
    });
    await this.audit.record({
      action: 'operator.access_request',
      entityType: 'User',
      entityId: userId,
      schoolId: assignment.schoolId,
    });
  }

  async create(input: CreateSchool): Promise<CreatedSchool> {
    const operatorId = currentContext()?.userId ?? null;
    if (
      await this.prisma.school.findUnique({ where: { slug: input.slug }, select: { id: true } })
    ) {
      throw new ConflictException('That web address is already taken. Try another.');
    }
    const schoolId = randomUUID();
    const termId = randomUUID();
    const classIds = input.classes.map(() => randomUUID());
    const invite = newInviteToken();

    await this.prisma.$transaction(async (tx) => {
      await tx.school.create({
        data: {
          id: schoolId,
          name: input.name,
          slug: input.slug,
          settings: input.payment ? { paymentDetails: input.payment } : {},
        },
      });
      await tx.term.create({
        data: {
          id: termId,
          schoolId,
          session: input.term.session,
          name: input.term.name,
          startsOn: toDbDate(input.term.startsOn),
          endsOn: toDbDate(input.term.endsOn),
        },
      });
      await tx.schoolClass.createMany({
        data: input.classes.map((c, i) => ({
          id: classIds[i]!,
          schoolId,
          name: c.name,
          code: c.code,
          aliases: [],
          sortOrder: i + 1,
        })),
      });
      await tx.classFee.createMany({
        data: input.classes.map((c, i) => ({
          schoolId,
          termId,
          classId: classIds[i]!,
          amountKobo: toDbKobo(c.feeKobo),
        })),
      });
      for (const item of input.feeItems) {
        const feeItemId = randomUUID();
        await tx.feeItem.create({
          data: {
            id: feeItemId,
            schoolId,
            termId,
            name: item.name,
            amountKobo: toDbKobo(item.amountKobo),
          },
        });
        await tx.feeItemClass.createMany({
          data: classIds.map((classId) => ({ schoolId, feeItemId, classId })),
        });
      }
      // Onboarding access: there's no proprietor yet to approve it. Once there is, they decide.
      if (operatorId)
        await tx.operatorAssignment.create({
          data: {
            schoolId,
            userId: operatorId,
            status: 'ACTIVE',
            expiresAt: daysFrom(new Date(), ONBOARDING_ACCESS_DAYS),
            decidedAt: new Date(),
          },
        });
      await tx.invite.create({
        data: {
          schoolId,
          email: input.proprietorEmail,
          role: 'PROPRIETOR',
          tokenHash: invite.tokenHash,
          expiresAt: invite.expiresAt,
          createdById: operatorId,
        },
      });
    });

    await this.audit.record({
      action: 'school.create',
      entityType: 'School',
      entityId: schoolId,
      schoolId,
      meta: { classes: input.classes.length, feeItems: input.feeItems.length },
    });
    return {
      slug: input.slug,
      name: input.name,
      inviteUrl: `${this.webOrigin}/invite/${invite.token}`,
    };
  }
}

@Controller('platform')
@UseGuards(OperatorOnlyGuard)
export class PlatformController {
  constructor(private readonly schools: PlatformSchoolsService) {}

  @Post('schools')
  create(@Body() body: unknown): Promise<CreatedSchool> {
    return this.schools.create(parseInput(createSchoolSchema, body));
  }

  @Post('schools/:schoolSlug/access-request')
  @HttpCode(204)
  requestAccess(@Param('schoolSlug') slug: string): Promise<void> {
    return this.schools.requestAccess(parseInput(schoolSlugSchema, slug));
  }
}

@Module({
  controllers: [PlatformController],
  providers: [PlatformSchoolsService, OperatorOnlyGuard],
})
export class PlatformModule {}
