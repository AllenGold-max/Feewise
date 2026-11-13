import type { IncomingMessage, ServerResponse } from 'node:http';

// Small, pure HTTP helpers for sessions and request hygiene, kept free of Nest so they're unit-tested directly.

export const SESSION_COOKIE = 'fw_session';

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      const value = part.slice(eq + 1).trim();
      try {
        return decodeURIComponent(value) || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** No Max-Age: the browser forgets it on close, and Redis enforces the idle and absolute timeouts. */
export function sessionCookie(token: string, secure: boolean): string {
  return [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export function clearedSessionCookie(secure: boolean): string {
  return [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Cross-site request forgery backstop on top of SameSite=Lax: a browser always sends Origin on a cross-site POST,
 * so a write from another site is refused. Requests without Origin (scripts, tests) carry no cookie by accident.
 */
export function isAllowedOrigin(
  method: string | undefined,
  origin: string | undefined,
  allowed: readonly string[],
): boolean {
  if (!method || SAFE_METHODS.has(method.toUpperCase())) return true;
  if (!origin) return true;
  return allowed.includes(origin);
}

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  // The API serves JSON and downloads, never pages.
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

/** Express-style middleware: security headers on every response, and the origin check on writes. */
export function securityMiddleware(allowedOrigins: readonly string[], production: boolean) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    if (production)
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.removeHeader('X-Powered-By');
    if (!isAllowedOrigin(req.method, req.headers.origin, allowedOrigins)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          statusCode: 403,
          message: 'This request came from another website, so it was refused.',
        }),
      );
      return;
    }
    next();
  };
}
