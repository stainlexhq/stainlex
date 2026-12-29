import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
  S3ServiceException,
} from '@aws-sdk/client-s3';

import type { IS3ObjectClient } from '../interfaces/i-s3-object-client.js';
import type { IObjectRead } from '../interfaces/i-object-read.js';
import type { IS3PutOptions } from '../interfaces/i-s3-put-options.js';

/** The status S3 answers a failed `If-Match` or `If-None-Match` with (design §1.3 S3-COND). */
const preconditionFailedStatus = 412;

/**
 * The S3 object client over `@aws-sdk/client-s3` (F48, M16 design S-3): the Lambda entry's binding of
 * `IS3ObjectClient`. Nothing on the Workers path imports it.
 *
 * @remarks
 * A key that does not exist answers 404 `NoSuchKey` only when the role also holds `s3:ListBucket`; without it S3
 * answers 403 (raw 12 G3), so a 403 is an access failure and rejects, never a missing object.
 */
export class AwsSdkS3ObjectClient implements IS3ObjectClient {
  /** @param client - the SDK client, built once per cold start with the function's region and role. */
  constructor(private readonly client: S3Client) {}

  /** @inheritdoc */
  async getObject(bucket: string, key: string): Promise<string | null> {
    try {
      const response = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return (await response.Body?.transformToString('utf-8')) ?? '';
    } catch (error) {
      if (error instanceof NoSuchKey) {
        return null;
      }
      throw error;
    }
  }

  /** @inheritdoc */
  async putObject(bucket: string, key: string, body: string, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }

  /** @inheritdoc */
  async readObject(bucket: string, key: string): Promise<IObjectRead | null> {
    try {
      const response = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const text = (await response.Body?.transformToString('utf-8')) ?? '';
      return { text, etag: response.ETag ?? '' };
    } catch (error) {
      if (error instanceof NoSuchKey) {
        return null;
      }
      throw error;
    }
  }

  /** @inheritdoc */
  async putObjectIf(
    bucket: string,
    key: string,
    body: string,
    options: IS3PutOptions,
  ): Promise<boolean> {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: options.contentType,
          IfMatch: options.ifMatch,
          IfNoneMatch: options.ifNoneMatch,
        }),
      );
      return true;
    } catch (error) {
      if (
        error instanceof S3ServiceException &&
        error.$metadata.httpStatusCode === preconditionFailedStatus
      ) {
        return false;
      }
      throw error;
    }
  }

  /** @inheritdoc */
  async listKeys(bucket: string, prefix: string): Promise<string[]> {
    const keys: string[] = [];
    let continuationToken: string | undefined;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );
      keys.push(
        ...(page.Contents ?? []).flatMap((object) =>
          object.Key === undefined ? [] : [object.Key],
        ),
      );
      continuationToken = page.NextContinuationToken;
    } while (continuationToken !== undefined);
    return keys;
  }

  /** @inheritdoc */
  async deleteObject(bucket: string, key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }
}

/**
 * Builds the SDK's client and the adapter over it.
 *
 * @param config - the client's settings, from `readS3ClientConfig`.
 * @returns the adapter.
 */
export function createAwsSdkS3ObjectClient(config: S3ClientConfig): AwsSdkS3ObjectClient {
  return new AwsSdkS3ObjectClient(new S3Client(config));
}
