import type { IS3ObjectClient } from '../interfaces/i-s3-object-client.js';
import type { IObjectRead } from '../interfaces/i-object-read.js';
import type { IS3ListedObject } from '../interfaces/i-s3-listed-object.js';
import type { IS3PutOptions } from '../interfaces/i-s3-put-options.js';

/** The instant writes are counted from: each is one second after the one before. */
const firstWriteAt = new Date('2026-12-28T10:00:00.000Z');

/** What a `writeObject` left in the fake: the bytes, and the headers the object would be served with. */
export interface IInMemoryS3Upload {
  bytes: Uint8Array;
  contentType: string;
  cacheControl: string | null;
}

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

  /** The bytes and headers of each `writeObject`, by `<bucket>/<key>`; `objects` holds the same bytes as text. */
  readonly uploads = new Map<string, IInMemoryS3Upload>();

  /** When each object was last written, by `<bucket>/<key>`; a spec may set it. */
  readonly modifiedAt = new Map<string, Date>();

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
  readObjectBytes(bucket: string, key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    return this.run(() => {
      const upload = this.uploads.get(`${bucket}/${key}`);
      return upload === undefined ? null : Uint8Array.from(upload.bytes);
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
  writeObject(
    bucket: string,
    key: string,
    body: Uint8Array,
    options: IS3PutOptions,
  ): Promise<string | null> {
    return this.run(() => {
      const stored = `${bucket}/${key}`;
      const isPresent = this.objects.has(stored);
      const isCreateRefused = options.ifNoneMatch === '*' && isPresent;
      const isReplaceRefused =
        options.ifMatch !== undefined && !(isPresent && this.etags.get(stored) === options.ifMatch);
      if (isCreateRefused || isReplaceRefused) {
        return null;
      }
      this.uploads.set(stored, {
        bytes: body,
        contentType: options.contentType,
        cacheControl: options.cacheControl ?? null,
      });
      return this.store(stored, new TextDecoder().decode(body));
    });
  }

  /** @inheritdoc */
  async writePieces(
    bucket: string,
    key: string,
    pieces: AsyncIterable<Uint8Array>,
    contentType: string,
  ): Promise<void> {
    const received: Uint8Array[] = [];
    for await (const piece of pieces) received.push(piece);
    await this.writeObject(bucket, key, Uint8Array.from(Buffer.concat(received)), { contentType });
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
  async listObjects(bucket: string, prefix: string): Promise<IS3ListedObject[]> {
    const keys = await this.listKeys(bucket, prefix);
    return keys.sort().map((key) => ({
      key,
      etag: this.etags.get(`${bucket}/${key}`) ?? '',
      modifiedAt: this.modifiedAt.get(`${bucket}/${key}`) ?? firstWriteAt,
      sizeBytes:
        this.uploads.get(`${bucket}/${key}`)?.bytes.byteLength ??
        Buffer.byteLength(this.objects.get(`${bucket}/${key}`) ?? ''),
    }));
  }

  /** @inheritdoc */
  deleteObject(bucket: string, key: string): Promise<void> {
    return this.run(() => {
      this.uploads.delete(`${bucket}/${key}`);
      this.objects.delete(`${bucket}/${key}`);
    });
  }

  private store(stored: string, body: string): string {
    this.writes += 1;
    const etag = `"etag-${this.writes}"`;
    this.objects.set(stored, body);
    this.etags.set(stored, etag);
    this.modifiedAt.set(stored, new Date(firstWriteAt.getTime() + this.writes * 1000));
    return etag;
  }

  private run<T>(action: () => T): Promise<T> {
    return this.failure === null ? Promise.resolve(action()) : Promise.reject(this.failure);
  }
}
