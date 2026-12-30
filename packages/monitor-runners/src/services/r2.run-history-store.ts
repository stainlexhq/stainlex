import { ClaimCreateOutcome, type IAlertClaim } from '@stainlex/monitor';

import type { IObjectRead } from '../interfaces/i-object-read.js';
import type { IObjectReplacement } from '../interfaces/i-object-replacement.js';
import type { IR2Bucket } from '../interfaces/i-r2-bucket.js';
import { ObjectRunHistoryStore } from './object.run-history-store.js';

/** The most keys one R2 `delete` takes (facts G9). */
const r2DeleteKeysMax = 1000;

/**
 * The end of the error R2 gives a key written more than once a second: the binding puts the number of the error there
 * (https://developers.cloudflare.com/r2/api/error-codes/, retrieved 2026-12-30).
 */
const r2TooManyRequestsEnding = '(10058)';

/** The media type of every history object. */
const httpMetadata = { contentType: 'application/json' };

/**
 * Keeps the run history in an R2 bucket (F48 M17, appendix §C.1): the Workers runner's `IRunHistoryStore`, through the
 * Worker's binding.
 *
 * @remarks
 * The summary replace is conditioned on the ETag the run read, through `onlyIf.etagMatches` (raw 14 G3, R2-WORKERS,
 * documented: `put` answers `null` and stores nothing when it fails), which answers `isConflict`. A summary that did
 * not exist is written unconditionally: the Workers wildcard form is UNCONFIRMED (raw 14 G3), so a first-write race
 * is last-writer-wins. Records and failure details are written unconditionally for the same reason: create-only
 * cannot be shown through the binding (raw 14 G3, UNCONFIRMED), and their keys are unique per run id and location,
 * so no two writers collide.
 *
 * For the same reason a quorum claim cannot be created through the binding: `createClaim` answers `unavailable`
 * without writing, so a Workers run on R2 alerts alone with `Monitor/QuorumUnavailable` (raw 14 G3, the brief's
 * fallback). Pointing every location's S3 store at the bucket's S3-compatible endpoint keeps the quorum (R2-S3,
 * `If-None-Match: *` CONFIRMED).
 */
export class R2RunHistoryStore extends ObjectRunHistoryStore {
  /**
   * @param bucket - the Worker's R2 binding.
   * @param keyPrefix - the keys' prefix in the bucket: empty, or ending in `/`.
   */
  constructor(
    private readonly bucket: IR2Bucket,
    keyPrefix: string,
  ) {
    super(keyPrefix);
  }

  /** Answers `unavailable`: the binding's create-only form is UNCONFIRMED (raw 14 G3). */
  override createClaim(_claim: IAlertClaim): Promise<ClaimCreateOutcome> {
    return Promise.resolve(ClaimCreateOutcome.unavailable);
  }

  /** @inheritdoc */
  protected async createObject(key: string, text: string): Promise<boolean> {
    await this.bucket.put(key, text, { httpMetadata });
    return true;
  }

  /** @inheritdoc */
  protected async replaceObject(
    key: string,
    text: string,
    revision: string | null,
  ): Promise<IObjectReplacement> {
    try {
      const stored = await this.bucket.put(
        key,
        text,
        revision === null ? { httpMetadata } : { httpMetadata, onlyIf: { etagMatches: revision } },
      );
      return { isWritten: stored !== null, revision: stored?.etag ?? null };
    } catch (error) {
      if (error instanceof Error && error.message.endsWith(r2TooManyRequestsEnding)) {
        return { isWritten: false, revision: null, isThrottled: true };
      }
      throw error;
    }
  }

  /** @inheritdoc */
  protected async overwriteObject(key: string, text: string): Promise<void> {
    await this.bucket.put(key, text, { httpMetadata });
  }

  /** @inheritdoc */
  protected async readObjectText(key: string): Promise<IObjectRead | null> {
    const object = await this.bucket.get(key);
    return object === null ? null : { text: await object.text(), etag: object.etag };
  }

  /** @inheritdoc */
  protected async listObjectKeys(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.bucket.list(cursor === undefined ? { prefix } : { prefix, cursor });
      keys.push(...page.objects.map(({ key }) => key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor !== undefined);
    return keys;
  }

  /** @inheritdoc */
  protected async deleteObjects(keys: string[]): Promise<void> {
    const batches: string[][] = [];
    for (let start = 0; start < keys.length; start += r2DeleteKeysMax) {
      batches.push(keys.slice(start, start + r2DeleteKeysMax));
    }
    await Promise.all(batches.map((batch) => this.bucket.delete(batch)));
  }
}
