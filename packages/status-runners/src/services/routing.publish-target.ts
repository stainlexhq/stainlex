import { resolve } from 'node:path';

import type {
  IBackupStore,
  IListedFile,
  IPublishedFile,
  IPublishOptions,
  IPublishTarget,
} from '@stainlex/status';

import type { IPublishTargetSources } from '../interfaces/i-publish-target-sources.js';
import { FolderPublishTarget } from './folder.publish-target.js';
import { GcsPublishTarget } from './gcs.publish-target.js';
import { S3PublishTarget } from './s3.publish-target.js';
import { parseStoreAddress } from './store-address.function.js';

/**
 * Publishes to the store an address names (F50, appendix §B): `s3://` to S3 and every store that speaks its protocol,
 * `gs://` to Cloud Storage, and any other path to a folder.
 *
 * @remarks
 * The store is chosen once, and nothing is opened until the first call.
 */
export class RoutingPublishTarget implements IPublishTarget, IBackupStore {
  private readonly target: IPublishTarget & IBackupStore;

  /**
   * @param address - the address, as in `publishTo`.
   * @param sources - the clients the object stores are opened with.
   * @throws StoreAddressInvalidException when the address names no store.
   */
  constructor(address: string, sources: IPublishTargetSources) {
    this.target = RoutingPublishTarget.selectTarget(address, sources);
  }

  /** @returns the target of the store the address names. */
  private static selectTarget(
    address: string,
    sources: IPublishTargetSources,
  ): IPublishTarget & IBackupStore {
    const store = parseStoreAddress(address);
    if (store === null) {
      return new FolderPublishTarget(resolve(sources.startDirectory ?? '.', address));
    }
    return store.scheme === 's3'
      ? new S3PublishTarget(sources.s3Client, store)
      : new GcsPublishTarget(sources.gcsClient, store);
  }

  /** @inheritdoc */
  read(key: string): Promise<IPublishedFile | null> {
    return this.target.read(key);
  }

  /** @inheritdoc */
  readBytes(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    return this.target.readBytes(key);
  }

  /** @inheritdoc */
  write(key: string, body: Uint8Array, options: IPublishOptions): Promise<string | null> {
    return this.target.write(key, body, options);
  }

  /** @inheritdoc */
  writePieces(key: string, pieces: AsyncIterable<Uint8Array>, contentType: string): Promise<void> {
    return this.target.writePieces(key, pieces, contentType);
  }

  /** @inheritdoc */
  list(prefix: string): Promise<IListedFile[]> {
    return this.target.list(prefix);
  }

  /** @inheritdoc */
  delete(key: string): Promise<void> {
    return this.target.delete(key);
  }
}
