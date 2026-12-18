import type { IR2Bucket } from '../interfaces/i-r2-bucket.js';
import type { IR2ListOptions } from '../interfaces/i-r2-list-options.js';
import type { IR2Object } from '../interfaces/i-r2-object.js';
import type { IR2ObjectBody } from '../interfaces/i-r2-object-body.js';
import type { IR2Objects } from '../interfaces/i-r2-objects.js';
import type { IR2PutOptions } from '../interfaces/i-r2-put-options.js';

/**
 * An R2 binding held in memory for specs: the fake of `IR2Bucket`, so no spec reaches Cloudflare (F48, M16 task 1031).
 *
 * @remarks
 * Every `put` gives the object a new ETag; a `put` whose `onlyIf.etagMatches` is not the key's current ETag stores
 * nothing and answers `null`, as the binding does (raw 14 G3). `list` answers in key order, `pageSize` objects a page with a cursor, as R2 does at 1,000. Set `failure` to make
 * every call reject with it, as an unavailable bucket does.
 */
export class InMemoryR2Bucket implements IR2Bucket {
  /** The stored text by key. */
  readonly objects = new Map<string, string>();
  /** The media type each object was stored with, by key. */
  readonly contentTypes = new Map<string, string>();
  /** The current ETag by key. */
  readonly etags = new Map<string, string>();
  private writes = 0;
  /** How many objects a `list` page holds. */
  pageSize = 1000;
  /** When set, every call rejects with it. */
  failure: Error | null = null;

  /** @inheritdoc */
  put(key: string, value: string, options: IR2PutOptions): Promise<IR2Object | null> {
    return this.answer(() => {
      if (options.onlyIf !== undefined && this.etags.get(key) !== options.onlyIf.etagMatches) {
        return null;
      }
      this.writes += 1;
      const etag = `etag-${this.writes}`;
      this.objects.set(key, value);
      this.contentTypes.set(key, options.httpMetadata.contentType);
      this.etags.set(key, etag);
      return { key, etag };
    });
  }

  /** @inheritdoc */
  get(key: string): Promise<IR2ObjectBody | null> {
    return this.answer(() => {
      const value = this.objects.get(key);
      return value === undefined
        ? null
        : { key, etag: this.etags.get(key) ?? '', text: () => Promise.resolve(value) };
    });
  }

  /** @inheritdoc */
  list(options: IR2ListOptions): Promise<IR2Objects> {
    return this.answer(() => {
      const keys = [...this.objects.keys()].filter((key) => key.startsWith(options.prefix)).sort();
      const start = options.cursor === undefined ? 0 : Number(options.cursor);
      const end = start + this.pageSize;
      const page = keys.slice(start, end).map((key) => ({ key, etag: this.etags.get(key) ?? '' }));
      return end < keys.length
        ? { objects: page, truncated: true, cursor: String(end) }
        : { objects: page, truncated: false };
    });
  }

  /** @inheritdoc */
  delete(keys: string[]): Promise<void> {
    return this.answer(() => {
      if (keys.length > 1000) {
        throw new Error('R2 deletes at most 1,000 keys a call');
      }
      keys.forEach((key) => {
        this.objects.delete(key);
        this.etags.delete(key);
        this.contentTypes.delete(key);
      });
    });
  }

  private answer<T>(action: () => T): Promise<T> {
    if (this.failure !== null) {
      return Promise.reject(this.failure);
    }
    try {
      return Promise.resolve(action());
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }
}
