import type { IGcsObjectClient, IGcsObjectRead } from '@stainlex/monitor-runners';
import type {
  IBackupStore,
  IListedFile,
  IPublishedFile,
  IPublishOptions,
  IPublishTarget,
} from '@stainlex/status';

import { PublishStoreFailedException } from '../exceptions/publish-store-failed.exception.js';
import type { IObjectPrefix } from '../interfaces/i-object-prefix.js';
import {
  formatStoreAddress,
  toListedKey,
  toListedNameStart,
  toObjectName,
} from './object-name.function.js';

/** How often a file is read that others keep changing between the two calls a read takes. */
const mostReads = 5;

/** The generation that stands for "there is no such object" in the condition of a write. */
const missingGeneration = '0';

/** @returns the generation a write must find; `null` when it has no condition. */
function resolveExpectedGeneration(options: IPublishOptions): string | null {
  return options.ifNoneMatch === '*' ? missingGeneration : (options.ifMatch ?? null);
}

/**
 * Publishes the page to Cloud Storage (F50, design part 1 §5.1).
 *
 * @remarks
 * The entity tag of a file is its generation, which is what Cloud Storage compares on a write. It opens only where
 * Google's own credentials are present (X-2); `StoreCredentialsService` says so. Keys are those a folder takes, so a page
 * can move from one store to another.
 */
export class GcsPublishTarget implements IPublishTarget, IBackupStore {
  /**
   * @param client - opens the store.
   * @param location - the bucket, and the folder in it.
   */
  constructor(
    private readonly client: IGcsObjectClient,
    private readonly location: IObjectPrefix,
  ) {}

  /** @inheritdoc */
  async read(key: string): Promise<IPublishedFile | null> {
    const { text, generation, problem } = await this.readUnchanged(
      toObjectName(this.location, key),
    );
    if (problem !== null) {
      throw this.buildFailure(`read "${key}"`, problem);
    }
    return text === null || generation === null ? null : { text, entityTag: generation };
  }

  /** @inheritdoc */
  async readBytes(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const name = toObjectName(this.location, key);
    return this.call(`read "${key}"`, () => this.client.readBytes(this.location.bucket, name));
  }

  /** @inheritdoc */
  async write(key: string, body: Uint8Array, options: IPublishOptions): Promise<string | null> {
    const name = toObjectName(this.location, key);
    if (options.ifMatch === '') {
      // No version has an empty tag.
      return null;
    }
    const outcome = await this.client.write({
      bucket: this.location.bucket,
      name,
      body,
      contentType: options.contentType,
      cacheControl: options.cacheControl,
      ifGenerationMatch: resolveExpectedGeneration(options),
    });
    if (outcome.isPreconditionFailed) {
      return null;
    }
    if (outcome.generation === null) {
      const reason = outcome.problem ?? 'Cloud Storage did not name the new generation';
      throw this.buildFailure(`write "${key}"`, reason);
    }
    return outcome.generation;
  }

  /** @inheritdoc */
  async writePieces(
    key: string,
    pieces: AsyncIterable<Uint8Array>,
    contentType: string,
  ): Promise<void> {
    const name = toObjectName(this.location, key);
    await this.call(`write "${key}"`, () =>
      this.client.writePieces(this.location.bucket, name, pieces, contentType),
    );
  }

  /** @inheritdoc */
  async list(prefix: string): Promise<IListedFile[]> {
    const objects = await this.call('list the files', () =>
      this.client.listObjects(this.location.bucket, toListedNameStart(this.location, prefix)),
    );
    return objects.flatMap(({ name, generation, modifiedAt, sizeBytes }) => {
      const key = toListedKey(this.location, name);
      return key === null ? [] : [{ key, entityTag: generation, modifiedAt, sizeBytes }];
    });
  }

  /** @inheritdoc */
  async delete(key: string): Promise<void> {
    const name = toObjectName(this.location, key);
    await this.call(`delete "${key}"`, () => this.client.delete(this.location.bucket, name));
  }

  /** Reads an object, again when it was changed between the call for its generation and the one for its text. */
  private async readUnchanged(name: string): Promise<IGcsObjectRead> {
    let object = await this.client.read(this.location.bucket, name);
    for (let reads = 1; object.isChangedMeanwhile === true && reads < mostReads; reads += 1) {
      object = await this.client.read(this.location.bucket, name);
    }
    return object;
  }

  /** Makes one call that rejects when it fails; the client's messages hold no token. */
  private async call<T>(action: string, send: () => Promise<T>): Promise<T> {
    try {
      return await send();
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'the reason is not known';
      throw this.buildFailure(action, reason);
    }
  }

  private buildFailure(action: string, reason: string): PublishStoreFailedException {
    return new PublishStoreFailedException(action, formatStoreAddress('gs', this.location), reason);
  }
}
