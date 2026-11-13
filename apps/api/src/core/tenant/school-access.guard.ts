import {
  applyDecorators,
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { schoolSlugSchema, type OperatorAccess } from '@feewise/shared';
import { PrismaService } from '../prisma.service';
import { currentContext, type Role } from '../request-context';
import { NO_ACCESS_MESSAGE, operatorAccess } from './operator-access';

export const ALL_ROLES: readonly Role[] = ['OPERATOR', 'PROPRIETOR', 'BURSAR'];
const ROLES_KEY = 'feewise:roles';

/**
 * The caller's role in a school: operators while their approved access lasts, everyone else by membership.
 * Null means no access.
 */
export function roleInSchool(input: {
  platformRole: 'OPERATOR' | null;
  operatorAccess: OperatorAccess['status'] | null;
  membershipRole: 'PROPRIETOR' | 'BURSAR' | null;
}): Role | null {
  if (input.platformRole === 'OPERATOR')
    return input.operatorAccess === 'ACTIVE' ? 'OPERATOR' : null;
  return input.membershipRole;
}

/**
 * Resolves `:schoolSlug`, checks the signed-in user may use that school and this route (PLAN.md §9), and puts the
 * school and role in the request context for the tenant-scoped client. The school never comes from the request body.
 * A school the caller can't use answers 404, so its existence isn't revealed.
 */
@Injectable()
export class SchoolAccessGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(execution: ExecutionContext): Promise<boolean> {
    const request = execution
      .switchToHttp()
      .getRequest<{ params?: Record<string, string | undefined> }>();
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException('Please sign in.');
    const notFound = new NotFoundException("We couldn't find that school.");
    const slug = schoolSlugSchema.safeParse(request.params?.schoolSlug);
    if (!slug.success) throw notFound;

    const school = await this.prisma.school.findUnique({
      where: { slug: slug.data },
      select: {
        id: true,
        memberships: { where: { userId: context.userId }, select: { role: true } },
        operatorAssignments: {
          where: { userId: context.userId },
          select: { status: true, expiresAt: true },
        },
      },
    });
    if (!school) throw notFound;
    const assignment = school.operatorAssignments[0];
    const access = assignment ? operatorAccess(assignment).status : null;
    const role = roleInSchool({
      platformRole: context.platformRole,
      operatorAccess: access,
      membershipRole: school.memberships[0]?.role ?? null,
    });
    // An assigned operator knows the school exists; tell them why they can't open it.
    if (!role && context.platformRole === 'OPERATOR' && access && access !== 'ACTIVE')
      throw new ForbiddenException(NO_ACCESS_MESSAGE[access]);
    if (!role) throw notFound;

    const allowed =
      this.reflector.getAllAndOverride<readonly Role[] | undefined>(ROLES_KEY, [
        execution.getHandler(),
        execution.getClass(),
      ]) ?? ALL_ROLES;
    if (!allowed.includes(role))
      throw new ForbiddenException(
        'Your role can’t do this. Ask your school’s proprietor if you need it.',
      );

    context.schoolId = school.id;
    context.role = role;
    return true;
  }
}

/** Use on controllers under `schools/:schoolSlug`. Every role may use the routes unless a method says otherwise. */
export const SchoolScoped = () => applyDecorators(UseGuards(SchoolAccessGuard));

/** Narrows a route to some roles, e.g. `@Allow('OPERATOR', 'BURSAR')`. */
export const Allow = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
