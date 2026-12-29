import type { IS3ObjectClient } from '@stainlex/monitor-runners';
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

/** @returns the status a store answered with; `null` when an error is not a store's answer. */
function resolveAnsweredStatus(error: Error): number | null {
  const metadata: unknown = '$metadata' in error ? error.$metadata : null;
  return typeof metadata === 'object' &&
    metadata !== null &&
    'httpStatusCode' in metadata &&
    typeof metadata.httpStatusCode === 'number'
    ? metadata.httpStatusCode
    : null;
}

/**
 * Says why a call failed. Of a store's answer only the error's name and the status are used, because some stores quote the
 * access key id in the text.
 */
function describeFailure(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'the reason is not known';
  }
  const status = resolveAnsweredStatus(error);
  if (status !== null) {
    return `${error.name}, HTTP ${String(status)}`;
  }
  return error.message === '' ? error.name : error.message;
}

/**
 * Publishes the page to S3, or to any store that speaks its protocol (F50, design part 1 §5.1).
 *
 * @remarks
 * The conditions of a write are the store's own `If-Match` and `If-None-Match`; `StoreConditionCheckService` finds a store
 * that ignores them. Keys are those a folder takes, so a page can move from one store to another.
 */
export class S3PublishTarget implements IPublishTarget, IBackupStore {
  /**
   * @param client - opens the store, with the variables of its role.
   * @param location - the bucket, and the folder in it.
   */
  constructor(
    private readonly client: IS3ObjectClient,
    private readonly location: IObjectPrefix,
  ) {}

  /** @inheritdoc */
  async read(key: string): Promise<IPublishedFile | null> {
    const name = toObjectName(this.location, key);
    const action = `read "${key}"`;
    const object = await this.call(action, () =>
      this.client.readObject(this.location.bucket, name),
    );
    if (object?.etag === '') {
      throw this.buildFailure(action, 'the store answered without an entity tag');
    }
    return object === null ? null : { text: object.text, entityTag: object.etag };
  }

  /** @inheritdoc */
  async readBytes(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const name = toObjectName(this.location, key);
    return this.call(`read "${key}"`, () =>
      this.client.readObjectBytes(this.location.bucket, name),
    );
  }

  /** @inheritdoc */
  async write(key: string, body: Uint8Array, options: IPublishOptions): Promise<string | null> {
    const name = toObjectName(this.location, key);
    if (options.ifMatch === '') {
      // No version has an empty tag, and the SDK would leave the condition out.
      return null;
    }
    return this.call(`write "${key}"`, () =>
      this.client.writeObject(this.location.bucket, name, body, options),
    );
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
    return objects.flatMap(({ key: name, etag, modifiedAt, sizeBytes }) => {
      const key = toListedKey(this.location, name);
      return key === null ? [] : [{ key, entityTag: etag, modifiedAt, sizeBytes }];
    });
  }

  /** @inheritdoc */
  async delete(key: string): Promise<void> {
    const name = toObjectName(this.location, key);
    await this.call(`delete "${key}"`, () => this.client.deleteObject(this.location.bucket, name));
  }

  /** Makes one call, and gives its failure a message that names the store and holds no key. */
  private async call<T>(action: string, send: () => Promise<T>): Promise<T> {
    try {
      return await send();
    } catch (error) {
      throw this.buildFailure(action, describeFailure(error));
    }
  }

  private buildFailure(action: string, reason: string): PublishStoreFailedException {
    return new PublishStoreFailedException(action, formatStoreAddress('s3', this.location), reason);
  }
}
