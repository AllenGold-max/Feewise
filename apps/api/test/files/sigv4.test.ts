import { describe, expect, it } from 'vitest';
import { encodeS3Path, sha256Hex, signRequest } from '../../src/core/files/sigv4';

// The worked examples from AWS's "Signature Calculations for the Authorization Header" documentation for S3.
const ACCESS = 'AKIAIOSFODNN7EXAMPLE';
const SECRET = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
const NOW = new Date('2013-05-24T00:00:00Z');
const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

const signatureOf = (headers: Record<string, string>) => /Signature=([0-9a-f]{64})$/.exec(headers.Authorization!)![1];

describe('signRequest', () => {
  it('reproduces AWS’s GET Object example, including a signed Range header', () => {
    const headers = signRequest({
      method: 'GET',
      host: 'examplebucket.s3.amazonaws.com',
      path: '/test.txt',
      headers: { Range: 'bytes=0-9' },
      payloadHash: EMPTY,
      accessKey: ACCESS,
      secretKey: SECRET,
      region: 'us-east-1',
      now: NOW,
    });
    expect(headers.Authorization).toContain(
      `Credential=${ACCESS}/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,`,
    );
    expect(signatureOf(headers)).toBe('f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
    expect(headers['x-amz-date']).toBe('20130524T000000Z');
  });

  it('reproduces AWS’s PUT Object example, with a "$" in the key and extra signed headers', () => {
    const body = 'Welcome to Amazon S3.';
    expect(sha256Hex(body)).toBe('44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072');
    const headers = signRequest({
      method: 'PUT',
      host: 'examplebucket.s3.amazonaws.com',
      path: `/${encodeS3Path('test$file.text')}`,
      headers: { Date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' },
      payloadHash: sha256Hex(body),
      accessKey: ACCESS,
      secretKey: SECRET,
      region: 'us-east-1',
      now: NOW,
    });
    expect(signatureOf(headers)).toBe('98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd');
  });

  it('changes when anything signed changes', () => {
    const base = {
      method: 'GET',
      host: 'localhost:9000',
      path: '/feewise-files/a/b.bin',
      payloadHash: EMPTY,
      accessKey: ACCESS,
      secretKey: SECRET,
      region: 'us-east-1',
      now: NOW,
    };
    const original = signatureOf(signRequest(base));
    expect(signatureOf(signRequest({ ...base, path: '/feewise-files/a/c.bin' }))).not.toBe(original);
    expect(signatureOf(signRequest({ ...base, host: 'localhost:9001' }))).not.toBe(original);
    expect(signatureOf(signRequest({ ...base, method: 'DELETE' }))).not.toBe(original);
    expect(signatureOf(signRequest({ ...base, now: new Date('2013-05-24T00:00:01Z') }))).not.toBe(original);
    expect(signatureOf(signRequest({ ...base, secretKey: 'another-secret' }))).not.toBe(original);
  });
});

describe('encodeS3Path', () => {
  it('encodes what S3 wants encoded and keeps the slashes', () => {
    expect(encodeS3Path('school-1/file-2.bin')).toBe('school-1/file-2.bin');
    expect(encodeS3Path('a b/c$d')).toBe('a%20b/c%24d');
    expect(encodeS3Path("it's(1)*")).toBe('it%27s%281%29%2A');
  });
});
