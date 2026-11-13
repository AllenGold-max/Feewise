import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { decryptField, encryptField } from '../crypto/field-cipher';

// Envelope encryption for uploaded files: each file gets its own AES-256-GCM data key, and that key is stored
// wrapped by the master key. Rotating or moving to a KMS only means re-wrapping data keys, not re-encrypting files.

export type SealedBlob = {
  ciphertext: Buffer;
  iv: string;
  authTag: string;
  /** The file's data key, encrypted with the master key (a field-cipher `v1.` token). */
  wrappedDataKey: string;
};

const ALGORITHM = 'aes-256-gcm';

export function sealBlob(plaintext: Buffer, masterKey: Buffer): SealedBlob {
  const dataKey = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, dataKey, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    ciphertext,
    iv: iv.toString('base64url'),
    authTag: cipher.getAuthTag().toString('base64url'),
    wrappedDataKey: encryptField(dataKey.toString('base64'), masterKey),
  };
}

export function openBlob(sealed: SealedBlob, masterKey: Buffer): Buffer {
  const dataKey = Buffer.from(decryptField(sealed.wrappedDataKey, masterKey), 'base64');
  const decipher = createDecipheriv(ALGORITHM, dataKey, Buffer.from(sealed.iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(sealed.authTag, 'base64url'));
  return Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]);
}
