import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { ServerResponse } from 'node:http';

/**
 * Replaces Nest's default handler for unexpected errors, which logs the error message. Messages (Prisma's
 * especially) can carry personal data, so only the error's type and code are logged, and the caller gets a plain
 * sentence. HttpExceptions are deliberate, user-facing responses and pass through unchanged.
 */
@Catch()
export class SafeErrorsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<ServerResponse>();

    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      send(
        response,
        exception.getStatus(),
        typeof body === 'string' ? { statusCode: exception.getStatus(), message: body } : body,
      );
      return;
    }

    const err = exception instanceof Error ? exception : new Error('Non-error thrown');
    this.logger.error({ err }, 'unhandled error');
    send(response, 500, {
      statusCode: 500,
      message: 'Something went wrong on our side. Please try again.',
    });
  }
}

function send(response: ServerResponse, status: number, body: unknown): void {
  if (response.headersSent) return;
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(body));
}
