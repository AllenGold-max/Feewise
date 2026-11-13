import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LocalDiskBlobStore } from '../../src/core/files/blob-store';

const root = mkdtempSync(join(tmpdir(), 'feewise-blobs-'));
const store = new LocalDiskBlobStore(root);
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('LocalDiskBlobStore', () => {
  it('writes, reads and removes blobs under its root', async () => {
    const key = '11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.bin';
    await store.write(key, Buffer.from('ciphertext'));
    expect((await store.read(key)).toString()).toBe('ciphertext');
    expect(readdirSync(join(root, '11111111-1111-1111-1111-111111111111'))).toHaveLength(1);
    await store.remove(key);
    await expect(store.read(key)).rejects.toThrow();
    await store.remove(key); // removing twice is fine (retention and purge may race)
  });

  it.each([
    '../escape.bin',
    '/etc/passwd',
    'a/../../b.bin',
    'C:\\Windows\\x.bin',
    'a\\b.bin',
    '',
    'a/b c.bin',
  ])('refuses unsafe key %j', async (key) => {
    await expect(store.write(key, Buffer.from('x'))).rejects.toThrow();
  });
});
