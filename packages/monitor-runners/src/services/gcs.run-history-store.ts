import { gcsAbsentGeneration } from '../constants/gcp-endpoint.constant.js';
import type { IGcsLocation } from '../interfaces/i-gcs-location.js';
import type { IGcsObjectClient } from '../interfaces/i-gcs-object-client.js';
import type { IGcsWriteResult } from '../interfaces/i-gcs-write-result.js';
import type { IObjectRead } from '../interfaces/i-object-read.js';
import type { IObjectReplacement } from '../interfaces/i-object-replacement.js';
import { parseGcsPath } from './gcs-path.function.js';
import { ObjectRunHistoryStore } from './object.run-history-store.js';

/** The problem of a `--history` that is not a `gs://` bucket path. */
const notGcsPathProblem = 'the history path is not a gs:// path of a bucket';

/** The most deletes in flight at once, so a first prune after a long gap is not thousands of calls at once. */
const deleteBatchSize = 20;

/** The media type of every history object. */
const jsonContentType = 'application/json';

/** The object-name prefix of a `--history` path: empty, or the path's folder with its slash. */
function toKeyPrefix(history: string): string {
  const root = parseGcsPath(history);
  return root === null || root.name === '' ? '' : `${root.name}/`;
}

/**
 * Keeps the run history as Cloud Storage objects (F48 M17, task 1212, appendix §C.1), for the Cloud Run runner, under
 * the `--history` path `gs://<bucket>/<prefix>`.
 *
 * @remarks
 * The layout and outcomes are `ObjectRunHistoryStore`'s. The preconditions are Cloud Storage's generations, as
 * `GcsMonitorStateStore` uses them: a record or failure detail is written with `ifGenerationMatch=0` (create-only), the
 * summary with the generation read as `ifGenerationMatch` (`0` when none existed), and a refused precondition (412)
 * answers `isConflict`. The revision is the generation. A path that is not a `gs://` bucket path fails every call with a
 * problem, which the base answers as an outcome, never a rejection.
 */
export class GcsRunHistoryStore extends ObjectRunHistoryStore {
  private readonly root: IGcsLocation | null;

  /**
   * @param client - makes the Cloud Storage calls.
   * @param history - the `gs://<bucket>/<prefix>` the run history sits under.
   */
  constructor(
    private readonly client: IGcsObjectClient,
    history: string,
  ) {
    super(toKeyPrefix(history));
    this.root = parseGcsPath(history);
  }

  /** @inheritdoc */
  protected async createObject(key: string, text: string): Promise<boolean> {
    return (await this.write(key, text, gcsAbsentGeneration)).isWritten;
  }

  /** @inheritdoc */
  protected async replaceObject(
    key: string,
    text: string,
    revision: string | null,
  ): Promise<IObjectReplacement> {
    const result = await this.send(key, text, revision ?? gcsAbsentGeneration);
    return result.isThrottled === true
      ? { isWritten: false, revision: null, isThrottled: true }
      : this.requireAnswer(result);
  }

  /** @inheritdoc */
  protected async overwriteObject(key: string, text: string): Promise<void> {
    await this.write(key, text, null);
  }

  /** @inheritdoc */
  protected async readObjectText(key: string): Promise<IObjectRead | null> {
    const object = await this.client.read(this.requireBucket(), key);
    if (object.problem !== null) {
      throw new Error(object.problem);
    }
    return object.text === null || object.generation === null
      ? null
      : { text: object.text, etag: object.generation };
  }

  /** @inheritdoc */
  protected listObjectKeys(prefix: string): Promise<string[]> {
    return this.client.list(this.requireBucket(), prefix);
  }

  /** @inheritdoc */
  protected async deleteObjects(keys: string[]): Promise<void> {
    const bucket = this.requireBucket();
    for (let start = 0; start < keys.length; start += deleteBatchSize) {
      await Promise.all(
        keys.slice(start, start + deleteBatchSize).map((key) => this.client.delete(bucket, key)),
      );
    }
  }

  /** Writes an object under a generation precondition, `null` for none; not written when the precondition failed. */
  private async write(
    key: string,
    text: string,
    ifGenerationMatch: string | null,
  ): Promise<IObjectReplacement> {
    return this.requireAnswer(await this.send(key, text, ifGenerationMatch));
  }

  /** Sends the write of an object under a generation precondition, `null` for none. */
  private send(
    key: string,
    text: string,
    ifGenerationMatch: string | null,
  ): Promise<IGcsWriteResult> {
    return this.client.write({
      bucket: this.requireBucket(),
      name: key,
      body: text,
      contentType: jsonContentType,
      ifGenerationMatch,
    });
  }

  /** What a write came to: written, or its precondition failed; throws the problem of any other. */
  private requireAnswer(result: IGcsWriteResult): IObjectReplacement {
    if (result.isWritten || result.isPreconditionFailed) {
      return { isWritten: result.isWritten, revision: result.generation };
    }
    throw new Error(result.problem ?? 'Cloud Storage did not write the object');
  }

  /** The bucket; throws the problem of a history path that is not a `gs://` bucket path. */
  private requireBucket(): string {
    if (this.root === null) {
      throw new Error(notGcsPathProblem);
    }
    return this.root.bucket;
  }
}
