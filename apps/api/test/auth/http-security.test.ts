import { describe, expect, it } from 'vitest';
import {
  clearedSessionCookie,
  isAllowedOrigin,
  readCookie,
  sessionCookie,
} from '../../src/core/auth/http-security';
import { operatorAccess } from '../../src/core/tenant/operator-access';
import { roleInSchool } from '../../src/core/tenant/school-access.guard';

describe('readCookie', () => {
  it('finds a cookie among others', () => {
    expect(readCookie('a=1; fw_session=abc_-; b=2', 'fw_session')).toBe('abc_-');
    expect(readCookie('fw_session=x%2By', 'fw_session')).toBe('x+y');
  });
  it('returns null when missing, empty or malformed', () => {
    expect(readCookie(undefined, 'fw_session')).toBeNull();
    expect(readCookie('other=1', 'fw_session')).toBeNull();
    expect(readCookie('fw_session=', 'fw_session')).toBeNull();
    expect(readCookie('fw_session=%E0%A4%A', 'fw_session')).toBeNull();
    expect(readCookie('xfw_session=1', 'fw_session')).toBeNull();
  });
});

describe('session cookies', () => {
  it('are httpOnly and SameSite=Lax, Secure in production, with no lifetime of their own', () => {
    expect(sessionCookie('tok', false)).toBe('fw_session=tok; Path=/; HttpOnly; SameSite=Lax');
    expect(sessionCookie('tok', true)).toBe(
      'fw_session=tok; Path=/; HttpOnly; SameSite=Lax; Secure',
    );
    expect(clearedSessionCookie(false)).toContain('Max-Age=0');
  });
});

describe('isAllowedOrigin', () => {
  const allowed = ['http://localhost:5173'];
  it('lets reads through from anywhere', () => {
    expect(isAllowedOrigin('GET', 'https://evil.example', allowed)).toBe(true);
  });
  it('refuses writes from other origins', () => {
    expect(isAllowedOrigin('POST', 'https://evil.example', allowed)).toBe(false);
    expect(isAllowedOrigin('delete', 'http://localhost:5174', allowed)).toBe(false);
  });
  it('allows writes from the web app, and from clients that send no Origin', () => {
    expect(isAllowedOrigin('POST', 'http://localhost:5173', allowed)).toBe(true);
    expect(isAllowedOrigin('POST', undefined, allowed)).toBe(true);
  });
});

describe('roleInSchool', () => {
  const operator = (operatorAccess: Parameters<typeof roleInSchool>[0]['operatorAccess']) =>
    roleInSchool({ platformRole: 'OPERATOR', operatorAccess, membershipRole: null });

  it('gives operators access only while the school’s approval lasts', () => {
    expect(operator('ACTIVE')).toBe('OPERATOR');
    for (const status of ['PENDING', 'EXPIRED', 'DECLINED', 'REMOVED', null] as const)
      expect(operator(status)).toBeNull();
  });
  it('ignores an operator’s stray membership: operators are approved, not invited', () => {
    expect(
      roleInSchool({ platformRole: 'OPERATOR', operatorAccess: null, membershipRole: 'BURSAR' }),
    ).toBeNull();
  });
  it('gives everyone else their membership role', () => {
    expect(
      roleInSchool({ platformRole: null, operatorAccess: null, membershipRole: 'PROPRIETOR' }),
    ).toBe('PROPRIETOR');
    expect(
      roleInSchool({ platformRole: null, operatorAccess: 'ACTIVE', membershipRole: null }),
    ).toBeNull();
  });
});

describe('operatorAccess', () => {
  const now = new Date('2026-10-26T12:00:00Z');
  it('expires approved access at its end date', () => {
    expect(
      operatorAccess({ status: 'ACTIVE', expiresAt: new Date('2026-11-01T00:00:00Z') }, now),
    ).toEqual({ status: 'ACTIVE', until: '2026-11-01T00:00:00.000Z' });
    expect(
      operatorAccess({ status: 'ACTIVE', expiresAt: new Date('2026-10-26T11:59:59Z') }, now),
    ).toEqual({ status: 'EXPIRED', until: '2026-10-26T11:59:59.000Z' });
    expect(operatorAccess({ status: 'ACTIVE', expiresAt: null }, now).status).toBe('EXPIRED');
  });
  it('passes other states through', () => {
    expect(operatorAccess({ status: 'PENDING', expiresAt: null }, now)).toEqual({
      status: 'PENDING',
      until: null,
    });
    expect(operatorAccess({ status: 'REMOVED', expiresAt: new Date('2027-01-01') }, now)).toEqual({
      status: 'REMOVED',
      until: null,
    });
  });
});
