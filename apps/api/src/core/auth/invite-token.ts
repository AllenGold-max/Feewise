import { randomBytes } from 'node:crypto';
import { hashToken } from './session-store';

export const INVITE_HOURS = 72;

/** A one-time invite link token: 32 random bytes for the link, and the hash that's stored (PLAN.md §9). */
export function newInviteToken(now = Date.now()): {
  token: string;
  tokenHash: string;
  expiresAt: Date;
} {
  const token = randomBytes(32).toString('base64url');
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(now + INVITE_HOURS * 60 * 60 * 1000),
  };
}
