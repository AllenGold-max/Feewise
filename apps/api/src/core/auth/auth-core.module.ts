import { Global, Module } from '@nestjs/common';
import { RateLimiter } from './rate-limiter';
import { SessionStore } from './session-store';

/** Sessions and rate limits, available everywhere: the request middleware, auth, people and purge all use them. */
@Global()
@Module({ providers: [SessionStore, RateLimiter], exports: [SessionStore, RateLimiter] })
export class AuthCoreModule {}
