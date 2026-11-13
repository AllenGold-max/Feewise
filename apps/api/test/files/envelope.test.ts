import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { openBlob, sealBlob } from '../../src/core/files/envelope';

const master = randomBytes(32);
const statement = Buffer.from(
  'Trans. Date,Remarks\r\n01-Sep-2026,NIP TRANSFER FROM FOLASADE BAKARE / MUMMY TOBI\r\n',
);

describe('sealBlob / openBlob', () => {
  it('round-trips any bytes, including an empty file', () => {
    expect(openBlob(sealBlob(statement, master), master).equals(statement)).toBe(true);
    expect(openBlob(sealBlob(Buffer.alloc(0), master), master).length).toBe(0);
    const binary = randomBytes(5000);
    expect(openBlob(sealBlob(binary, master), master).equals(binary)).toBe(true);
  });

  it('never stores the plaintext', () => {
    const sealed = sealBlob(statement, master);
    expect(sealed.ciphertext.includes(Buffer.from('MUMMY TOBI'))).toBe(false);
    expect(sealed.wrappedDataKey.startsWith('v1.')).toBe(true);
  });

  it('uses a fresh data key and IV for every file', () => {
    const a = sealBlob(statement, master);
    const b = sealBlob(statement, master);
    expect(a.wrappedDataKey).not.toBe(b.wrappedDataKey);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext.equals(b.ciphertext)).toBe(false);
  });

  it('refuses tampered ciphertext, a tampered tag, or the wrong master key', () => {
    const sealed = sealBlob(statement, master);
    const flipped = Buffer.from(sealed.ciphertext);
    flipped[0] = flipped[0]! ^ 0xff;
    expect(() => openBlob({ ...sealed, ciphertext: flipped }, master)).toThrow();
    expect(() =>
      openBlob({ ...sealed, authTag: sealBlob(statement, master).authTag }, master),
    ).toThrow();
    expect(() => openBlob(sealed, randomBytes(32))).toThrow();
  });
});
