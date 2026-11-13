import { BadRequestException, type ArgumentsHost } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { Env } from '../src/core/env';
import { SafeErrorsFilter } from '../src/core/errors.filter';
import { loggerParams } from '../src/core/logger.config';

type ErrSerializer = (err: { type?: string; code?: unknown; stack?: string }) => {
  type?: string;
  code?: unknown;
  stack?: string;
};

const env = { NODE_ENV: 'test', LOG_LEVEL: 'info' } as Env;
const serializers = (
  loggerParams(env).pinoHttp as unknown as { serializers: { err: ErrSerializer } }
).serializers;

describe('error log serializer', () => {
  it('keeps the type, code and stack frames, and drops every line of the message', () => {
    const stack = [
      'PrismaClientKnownRequestError: ',
      'Invalid `prisma.guardian.create()` invocation:',
      'Unique constraint failed on the fields: (`phone`) value +2348031234417 for FOLASADE BAKARE',
      '    at r (C:\\app\\node_modules\\@prisma\\client\\runtime\\library.js:112:2770)',
      '    at async Proxy.create (C:\\app\\dist\\x.js:25:9)',
    ].join('\n');
    const out = serializers.err({ type: 'PrismaClientKnownRequestError', code: 'P2002', stack });
    expect(out.type).toBe('PrismaClientKnownRequestError');
    expect(out.code).toBe('P2002');
    expect(out.stack).toContain('at r (');
    expect(JSON.stringify(out)).not.toMatch(/Invalid|Unique|2348031234417|BAKARE/);
  });
});

describe('SafeErrorsFilter', () => {
  const run = (exception: unknown) => {
    const res = {
      statusCode: 0,
      headersSent: false,
      body: '',
      headers: {} as Record<string, string>,
      setHeader(k: string, v: string) {
        this.headers[k] = v;
      },
      end(b: string) {
        this.body = b;
      },
    };
    const host = { switchToHttp: () => ({ getResponse: () => res }) } as unknown as ArgumentsHost;
    new SafeErrorsFilter().catch(exception, host);
    return { status: res.statusCode, body: JSON.parse(res.body) as { message: string } };
  };

  it('passes deliberate, user-facing errors through unchanged', () => {
    expect(run(new BadRequestException('That file is empty.'))).toEqual({
      status: 400,
      body: { statusCode: 400, message: 'That file is empty.', error: 'Bad Request' },
    });
  });

  it('answers unexpected errors with a plain sentence, never their message', () => {
    const result = run(new Error('Invalid `prisma.student.findMany()` invocation: Tobi Akinola'));
    expect(result.status).toBe(500);
    expect(result.body.message).toBe('Something went wrong on our side. Please try again.');
    expect(JSON.stringify(result.body)).not.toContain('Tobi');
  });
});
