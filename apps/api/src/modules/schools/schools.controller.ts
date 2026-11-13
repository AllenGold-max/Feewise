import { Controller, Get, Module, UnauthorizedException } from '@nestjs/common';
import type { SchoolSummary } from '@feewise/shared';
import { currentContext } from '../../core/request-context';
import { AuthModule } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';

/** The schools the signed-in person can open: their own, or for operators the ones they're assigned to. */
@Controller('schools')
export class SchoolsController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  async list(): Promise<SchoolSummary[]> {
    const userId = currentContext()?.userId;
    if (!userId) throw new UnauthorizedException('Please sign in.');
    // Only the schools they can open now; operators see their pending and ended access on the school list (/auth/me).
    return (await this.auth.me(userId)).schools
      .filter((s) => !s.access || s.access.status === 'ACTIVE')
      .map(({ slug, name }) => ({ slug, name }));
  }
}

@Module({ imports: [AuthModule], controllers: [SchoolsController] })
export class SchoolsModule {}
