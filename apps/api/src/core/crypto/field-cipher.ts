import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

// Field-level encryption for personal data stored in columns (guardian phone numbers).
// Token format: v1.<iv>.<auth tag>.<ciphertext>, base64url. The version prefix leaves room for key rotation.

const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;

export function encryptField(plaintext: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [
    VERSION,
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    data.toString('base64url'),
  ].join('.');
}

export function decryptField(token: string, key: Buffer): string {
  const [version, iv, tag, data, ...extra] = token.split('.');
  if (version !== VERSION || !iv || !tag || data === undefined || extra.length > 0) {
    throw new Error('Unrecognised encrypted field');
  }
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(data, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

/** Keyed hash for finding equal values (e.g. siblings sharing a phone) without decrypting. */
export function hashForLookup(value: string, key: Buffer): string {
  return createHmac('sha256', key).update(value, 'utf8').digest('hex');
}

export function parseKey(base64: string, variableName: string): Buffer {
  const key = Buffer.from(base64, 'base64');
  if (key.length !== KEY_BYTES)
    throw new Error(`${variableName} must be ${KEY_BYTES} bytes, base64-encoded`);
  return key;
}
