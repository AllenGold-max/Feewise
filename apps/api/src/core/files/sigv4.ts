import { createHash, createHmac } from 'node:crypto';

// AWS Signature Version 4 for S3, with nothing but node:crypto. Pure, so it's tested against the examples AWS
// publishes (test/files/sigv4.test.ts). Used by S3BlobStore for any S3-compatible service (AWS S3, MinIO, ...).

export const sha256Hex = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data, 'utf8').digest();

/** S3 encodes every byte except unreserved characters; "/" separates the key's path segments and is kept. */
export function encodeS3Path(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join('/');
}

export type SignInput = {
  method: string;
  /** "examplebucket.s3.amazonaws.com", or "localhost:9000" (with the port when it isn't the default). */
  host: string;
  /** The path as it goes on the wire, already encoded: "/bucket/some%24key". */
  path: string;
  /** Headers to send and sign, besides host, x-amz-date and x-amz-content-sha256, which are added here. */
  headers?: Record<string, string>;
  payloadHash: string;
  accessKey: string;
  secretKey: string;
  region: string;
  now: Date;
};

/** The headers to send: the ones passed in, plus x-amz-date, x-amz-content-sha256 and Authorization. */
export function signRequest(input: SignInput): Record<string, string> {
  const amzDate = input.now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${input.region}/s3/aws4_request`;

  const sent: Record<string, string> = {
    ...input.headers,
    'x-amz-content-sha256': input.payloadHash,
    'x-amz-date': amzDate,
  };
  const toSign = Object.entries({ ...sent, host: input.host })
    .map(([name, value]) => [name.toLowerCase(), value.trim().replace(/\s+/g, ' ')] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const signedHeaders = toSign.map(([name]) => name).join(';');

  const canonicalRequest = [
    input.method,
    input.path,
    '', // no query string
    ...toSign.map(([name, value]) => `${name}:${value}`),
    '',
    signedHeaders,
    input.payloadHash,
  ].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');

  const key = hmac(hmac(hmac(hmac(`AWS4${input.secretKey}`, day), input.region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', key).update(stringToSign, 'utf8').digest('hex');

  return {
    ...sent,
    Authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}
