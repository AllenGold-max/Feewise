import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { RequestMethod } from '@nestjs/common';
import type { Params } from 'nestjs-pino';
import type { Env } from './env';

// Defence in depth only. The real rule is: log IDs, counts and codes, never personal data (CLAUDE.md).
const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.passwordHash',
  '*.email',
  '*.phone',
  '*.phoneE164',
  '*.firstName',
  '*.lastName',
  '*.fullName',
  '*.narration',
  '*.senderName',
];

type SerializedReq = { id?: unknown; method?: string; url?: string };
type SerializedRes = { statusCode?: number };
type SerializedErr = { type?: string; code?: unknown; stack?: string };

export function loggerParams(env: Env): Params {
  return {
    // Nest 11's router (path-to-regexp v8) needs a named wildcard; nestjs-pino's default '*' triggers a warning.
    forRoutes: [{ path: '{*splat}', method: RequestMethod.ALL }],
    pinoHttp: {
      level: env.LOG_LEVEL,
      genReqId: (req: IncomingMessage, res: ServerResponse) => {
        const incoming = req.headers['x-request-id'];
        const id = typeof incoming === 'string' && incoming.length <= 64 ? incoming : randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      redact: { paths: REDACT_PATHS, censor: '[redacted]' },
      serializers: {
        // Query strings can carry search terms (student names), so log the path only.
        req: (req: SerializedReq) => ({
          id: req.id,
          method: req.method,
          path: req.url?.split('?')[0],
        }),
        res: (res: SerializedRes) => ({ statusCode: res.statusCode }),
        // Error messages (Prisma's especially) can echo row values, and span several lines of the stack.
        // Keep the type, code and the "at ..." frames only.
        err: (err: SerializedErr) => ({
          type: err.type,
          code: err.code,
          stack: err.stack
            ?.split('\n')
            .filter((line) => /^\s+at /.test(line))
            .join('\n'),
        }),
      },
      transport:
        env.NODE_ENV === 'development'
          ? { target: 'pino-pretty', options: { singleLine: true, translateTime: 'SYS:HH:MM:ss' } }
          : undefined,
    },
  };
}
