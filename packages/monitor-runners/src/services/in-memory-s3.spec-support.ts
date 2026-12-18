import type { IS3ObjectClient } from '../interfaces/i-s3-object-client.js';
import type { IObjectRead } from '../interfaces/i-object-read.js';
import type { IS3PutOptions } from '../interfaces/i-s3-put-options.js';

/**
 * An in-memory bucket for specs: the fake of `IS3ObjectClient`, so no spec makes an AWS call.
 *
 * @remarks
 * Objects are keyed `<bucket>/<key>`. Every write gives the object a new ETag, which a conditional write checks as S3
 * does: `ifNoneMatch` needs the key absent and `ifMatch` the ETag unchanged, else nothing is written and the answer is
 * `false`. Set `failure` to make every call reject with it, as an `AccessDenied` does.
 */
export class InMemoryS3ObjectClient implements IS3ObjectClient {
  /** The stored text by `<bucket>/<key>`. */
  readonly objects = new Map<string, string>();

  /** The current ETag by `<bucket>/<key>`. */
  readonly etags = new Map<string, string>();

  private writes = 0;

  /** When set, every call rejects with it. */
  failure: Error | null = null;

  /** @inheritdoc */
  getObject(bucket: string, key: string): Promise<string | null> {
    return this.run(() => this.objects.get(`${bucket}/${key}`) ?? null);
  }

  /** @inheritdoc */
  putObject(bucket: string, key: string, body: string, _contentType: string): Promise<void> {
    return this.run(() => {
      this.store(`${bucket}/${key}`, body);
    });
  }

  /** @inheritdoc */
  readObject(bucket: string, key: string): Promise<IObjectRead | null> {
    return this.run(() => {
      const stored = `${bucket}/${key}`;
      const text = this.objects.get(stored);
      return text === undefined ? null : { text, etag: this.etags.get(stored) ?? '' };
    });
  }

  /** @inheritdoc */
  putObjectIf(bucket: string, key: string, body: string, options: IS3PutOptions): Promise<boolean> {
    return this.run(() => {
      const stored = `${bucket}/${key}`;
      const holds =
        options.ifNoneMatch === '*'
          ? !this.objects.has(stored)
          : this.etags.get(stored) === options.ifMatch;
      if (holds) {
        this.store(stored, body);
      }
      return holds;
    });
  }

  /** @inheritdoc */
  listKeys(bucket: string, prefix: string): Promise<string[]> {
    return this.run(() =>
      [...this.objects.keys()]
        .filter((stored) => stored.startsWith(`${bucket}/${prefix}`))
        .map((stored) => stored.slice(bucket.length + 1)),
    );
  }

  /** @inheritdoc */
  deleteObject(bucket: string, key: string): Promise<void> {
    return this.run(() => {
      this.objects.delete(`${bucket}/${key}`);
    });
  }

  private store(stored: string, body: string): void {
    this.writes += 1;
    this.objects.set(stored, body);
    this.etags.set(stored, `"etag-${this.writes}"`);
  }

  private run<T>(action: () => T): Promise<T> {
    return this.failure === null ? Promise.resolve(action()) : Promise.reject(this.failure);
  }
}
