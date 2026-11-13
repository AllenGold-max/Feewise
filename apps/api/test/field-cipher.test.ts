import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  decryptField,
  encryptField,
  hashForLookup,
  parseKey,
} from '../src/core/crypto/field-cipher';

const key = randomBytes(32);
const otherKey = randomBytes(32);
const phone = '+2348001234567';

describe('encryptField / decryptField', () => {
  it('round-trips', () => {
    expect(decryptField(encryptField(phone, key), key)).toBe(phone);
    expect(decryptField(encryptField('', key), key)).toBe('');
    expect(decryptField(encryptField('Folásadé Ọ̀bá ₦', key), key)).toBe('Folásadé Ọ̀bá ₦');
  });

  it('produces a versioned token that never contains the plaintext', () => {
    const token = encryptField(phone, key);
    expect(token.startsWith('v1.')).toBe(true);
    expect(token).not.toContain('2348001234567');
  });

  it('uses a fresh IV every time', () => {
    expect(encryptField(phone, key)).not.toBe(encryptField(phone, key));
  });

  it('refuses a tampered token', () => {
    const [version, iv, tag, data] = encryptField(phone, key).split('.');
    const flipped = data!.startsWith('A') ? `B${data!.slice(1)}` : `A${data!.slice(1)}`;
    expect(() => decryptField([version, iv, tag, flipped].join('.'), key)).toThrow();
  });

  it('refuses the wrong key and malformed tokens', () => {
    expect(() => decryptField(encryptField(phone, key), otherKey)).toThrow();
    expect(() => decryptField('not-a-token', key)).toThrow();
    expect(() => decryptField('v2.a.b.c', key)).toThrow();
  });
});

describe('hashForLookup', () => {
  it('is deterministic for the same key and value', () => {
    expect(hashForLookup(phone, key)).toBe(hashForLookup(phone, key));
    expect(hashForLookup(phone, key)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes with the key and with the value', () => {
    expect(hashForLookup(phone, key)).not.toBe(hashForLookup(phone, otherKey));
    expect(hashForLookup(phone, key)).not.toBe(hashForLookup('+2348001234568', key));
  });
});

describe('parseKey', () => {
  it('accepts 32 bytes of base64', () => {
    expect(parseKey(key.toString('base64'), 'FIELD_ENCRYPTION_KEY')).toEqual(key);
  });

  it('rejects anything else, naming the variable but not the value', () => {
    expect(() => parseKey(randomBytes(16).toString('base64'), 'FIELD_ENCRYPTION_KEY')).toThrow(
      /FIELD_ENCRYPTION_KEY/,
    );
    expect(() => parseKey('', 'PHONE_HASH_KEY')).toThrow(/PHONE_HASH_KEY/);
  });
});
