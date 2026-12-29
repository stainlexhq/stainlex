import type { IObjectRead } from '../interfaces/i-object-read.js';
import type { IObjectReplacement } from '../interfaces/i-object-replacement.js';
import type { IS3Location } from '../interfaces/i-s3-location.js';
import type { IS3ObjectClient } from '../interfaces/i-s3-object-client.js';
import { ObjectRunHistoryStore } from './object.run-history-store.js';

/** The most deletes in flight at once, so a first prune after a long gap cannot flood the Lambda's connections. */
const deleteBatchSize = 20;

/** The media type of every history object. */
const jsonContentType = 'application/json';

/**
 * Keeps the run history in an S3 bucket (F48 M17, appendix §C.1): the Lambda runner's `IRunHistoryStore`, under the
 * `--history` path `s3://<bucket>/<prefix>`.
 *
 * @remarks
 * Preconditions are S3's conditional writes (design §1.3 S3-COND, CONFIRMED): a record or failure detail is written with
 * `If-None-Match: *`, so a repeated run cannot rewrite it, and the summary with `If-Match` on the ETag the run read
 * (`If-None-Match: *` when none existed), so a concurrent run's summary is never overwritten. A refused precondition
 * (412) answers `isConflict`, which the run raises as a `HistoryConflict` Warning.
 */
export class S3RunHistoryStore extends ObjectRunHistoryStore {
  /**
   * @param client - the bucket's client.
   * @param location - the bucket and key prefix from `parseS3Location(history)`.
   */
  constructor(
    private readonly client: IS3ObjectClient,
    private readonly location: IS3Location,
  ) {
    super(location.key === '' || location.key.endsWith('/') ? location.key : `${location.key}/`);
  }

  /** @inheritdoc */
  protected createObject(key: string, text: string): Promise<boolean> {
    return this.client.putObjectIf(this.location.bucket, key, text, {
      contentType: jsonContentType,
      ifNoneMatch: '*',
    });
  }

  /** @inheritdoc */
  protected async replaceObject(
    key: string,
    text: string,
    revision: string | null,
  ): Promise<IObjectReplacement> {
    const etag = await this.client.writeObject(
      this.location.bucket,
      key,
      new TextEncoder().encode(text),
      revision === null
        ? { contentType: jsonContentType, ifNoneMatch: '*' }
        : { contentType: jsonContentType, ifMatch: revision },
    );
    return { isWritten: etag !== null, revision: etag };
  }

  /** @inheritdoc */
  protected overwriteObject(key: string, text: string): Promise<void> {
    return this.client.putObject(this.location.bucket, key, text, jsonContentType);
  }

  /** @inheritdoc */
  protected readObjectText(key: string): Promise<IObjectRead | null> {
    return this.client.readObject(this.location.bucket, key);
  }

  /** @inheritdoc */
  protected listObjectKeys(prefix: string): Promise<string[]> {
    return this.client.listKeys(this.location.bucket, prefix);
  }

  /** @inheritdoc */
  protected async deleteObjects(keys: string[]): Promise<void> {
    for (let start = 0; start < keys.length; start += deleteBatchSize) {
      await Promise.all(
        keys
          .slice(start, start + deleteBatchSize)
          .map((key) => this.client.deleteObject(this.location.bucket, key)),
      );
    }
  }
}
