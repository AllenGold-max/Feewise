import type { IncomingHttpHeaders } from 'node:http';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Module,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  acceptInviteSchema,
  changePasswordSchema,
  inviteTokenSchema,
  loginSchema,
  type InvitePreview,
  type Me,
} from '@feewise/shared';
import {
  clearedSessionCookie,
  readCookie,
  SESSION_COOKIE,
  sessionCookie,
} from '../../core/auth/http-security';
import { ENV, type Env } from '../../core/env';
import { currentContext } from '../../core/request-context';
import { parseInput } from '../../core/validation';
import { AuthService } from './auth.service';

// Only the parts of Express's request and response these routes use.
type HttpRequest = { headers: IncomingHttpHeaders; socket: { remoteAddress?: string } };
type HttpResponse = { setHeader(name: string, value: string): unknown };

const clientIp = (req: HttpRequest) => req.socket.remoteAddress ?? 'unknown';

@Controller('auth')
export class AuthController {
  private readonly secureCookies: boolean;

  constructor(
    private readonly auth: AuthService,
    @Inject(ENV) env: Env,
  ) {
    this.secureCookies = env.NODE_ENV === 'production';
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Req() req: HttpRequest,
    @Res({ passthrough: true }) res: HttpResponse,
  ): Promise<Me> {
    const { token, me } = await this.auth.login(parseInput(loginSchema, body), clientIp(req));
    res.setHeader('Set-Cookie', sessionCookie(token, this.secureCookies));
    return me;
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() req: HttpRequest,
    @Res({ passthrough: true }) res: HttpResponse,
  ): Promise<void> {
    await this.auth.logout(
      readCookie(req.headers.cookie, SESSION_COOKIE),
      currentContext()?.userId ?? null,
    );
    res.setHeader('Set-Cookie', clearedSessionCookie(this.secureCookies));
  }

  @Get('me')
  me(): Promise<Me> {
    const userId = currentContext()?.userId;
    if (!userId) throw new UnauthorizedException('Please sign in.');
    return this.auth.me(userId);
  }

  @Post('password')
  @HttpCode(204)
  async changePassword(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: HttpResponse,
  ): Promise<void> {
    const userId = currentContext()?.userId;
    if (!userId) throw new UnauthorizedException('Please sign in.');
    const token = await this.auth.changePassword(userId, parseInput(changePasswordSchema, body));
    res.setHeader('Set-Cookie', sessionCookie(token, this.secureCookies));
  }

  @Get('invites/:token')
  invite(@Param('token') token: string, @Req() req: HttpRequest): Promise<InvitePreview> {
    return this.auth.previewInvite(parseInput(inviteTokenSchema, token), clientIp(req));
  }

  @Post('invites/:token/accept')
  @HttpCode(200)
  async accept(
    @Param('token') token: string,
    @Body() body: unknown,
    @Req() req: HttpRequest,
    @Res({ passthrough: true }) res: HttpResponse,
  ): Promise<Me> {
    const { token: sessionToken, me } = await this.auth.acceptInvite(
      parseInput(inviteTokenSchema, token),
      parseInput(acceptInviteSchema, body),
      clientIp(req),
    );
    res.setHeader('Set-Cookie', sessionCookie(sessionToken, this.secureCookies));
    return me;
  }
}

@Module({ controllers: [AuthController], providers: [AuthService], exports: [AuthService] })
export class AuthModule {}
