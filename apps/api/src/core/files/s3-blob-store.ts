import { SAFE_KEY, type BlobStore } from './blob-store';
import { encodeS3Path, sha256Hex, signRequest } from './sigv4';

export type S3Config = {
  /** "https://s3.eu-west-1.amazonaws.com", or a MinIO / other S3-compatible URL. */
  endpoint: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  region: string;
  /** "https://endpoint/bucket/key". AWS prefers "https://bucket.endpoint/key"; MinIO needs path style. */
  pathStyle: boolean;
};

const ATTEMPTS = 3;
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class S3Error extends Error {
  override name = 'S3Error';
  constructor(
    readonly status: number,
    method: string,
  ) {
    // The response body is never included: it could echo request details.
    super(`S3 ${method} failed (${status})`);
  }
}

/**
 * Production backend: ciphertext in an S3-compatible bucket (PLAN.md §9). It only ever sees what FileStore has
 * already encrypted, so a leaked bucket is a pile of ciphertext. Talks to the bucket directly with signed requests,
 * so it works with AWS S3, MinIO and any compatible provider, with no SDK to install or keep patched.
 */
export class S3BlobStore implements BlobStore {
  constructor(
    private readonly config: S3Config,
    private readonly send: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date(),
    private readonly retryDelayMs = 250,
  ) {}

  async write(key: string, data: Buffer): Promise<void> {
    await this.call('PUT', key, data);
  }

  async read(key: string): Promise<Buffer> {
    const res = await this.call('GET', key);
    return Buffer.from(await res.arrayBuffer());
  }

  async remove(key: string): Promise<void> {
    // Deleting what isn't there is fine: the goal (it's gone) is met.
    await this.call('DELETE', key, undefined, [404]);
  }

  private async call(method: string, key: string, body?: Buffer, okStatuses: number[] = []): Promise<Response> {
    if (!SAFE_KEY.test(key)) throw new Error('Unsafe storage key');
    const { url, host, path } = this.locate(key);
    let lastStatus = 0;

    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      // Signed afresh each time: the signature is only valid for minutes.
      const headers = signRequest({
        method,
        host,
        path,
        headers: body ? { 'content-type': 'application/octet-stream' } : {},
        payloadHash: sha256Hex(body ?? ''),
        accessKey: this.config.accessKey,
        secretKey: this.config.secretKey,
        region: this.config.region,
        now: this.now(),
      });
      try {
        const res = await this.send(url, { method, headers, body: body ? new Uint8Array(body) : undefined });
        if (res.ok || okStatuses.includes(res.status)) return res;
        lastStatus = res.status;
        await res.arrayBuffer().catch(() => undefined);
        if (!RETRY_STATUSES.has(res.status)) break;
      } catch {
        lastStatus = 0; // the network dropped: try again
      }
      if (attempt < ATTEMPTS) await wait(this.retryDelayMs * 2 ** (attempt - 1));
    }
    throw new S3Error(lastStatus, method);
  }

  private locate(key: string): { url: string; host: string; path: string } {
    const endpoint = new URL(this.config.endpoint);
    const encoded = encodeS3Path(key);
    if (this.config.pathStyle) {
      const path = `/${this.config.bucket}/${encoded}`;
      return { url: `${endpoint.origin}${path}`, host: endpoint.host, path };
    }
    const host = `${this.config.bucket}.${endpoint.host}`;
    return { url: `${endpoint.protocol}//${host}/${encoded}`, host, path: `/${encoded}` };
  }
}
