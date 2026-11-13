import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import { readCookie, SESSION_COOKIE } from './auth/http-security';
import { SessionStore, type Session } from './auth/session-store';
import { runWithContext } from './request-context';

/** Opens the request context with the signed-in user, if any. The school is filled in later by SchoolAccessGuard. */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  private readonly logger = new Logger(RequestContextMiddleware.name);

  constructor(private readonly sessions: SessionStore) {}

  async use(
    req: IncomingMessage & { id?: unknown },
    res: ServerResponse,
    next: () => void,
  ): Promise<void> {
    const header = res.getHeader('x-request-id');
    const requestId =
      typeof req.id === 'string' ? req.id : typeof header === 'string' ? header : randomUUID();
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    let session: Session | null = null;
    if (token) {
      try {
        session = await this.sessions.touch(token);
      } catch (err) {
        // Fail closed: without Redis nobody is signed in.
        this.logger.error({ err }, 'session lookup failed');
      }
    }
    runWithContext(
      {
        requestId,
        userId: session?.userId ?? null,
        role: null,
        schoolId: null,
        platformRole: session?.platformRole ?? null,
      },
      next,
    );
  }
}
