import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  type CompletedPart,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  type PutObjectCommandOutput,
  S3Client,
  type S3ClientConfig,
  S3ServiceException,
  type _Object as S3Object,
  UploadPartCommand,
} from '@aws-sdk/client-s3';

import type { IS3CallLimits } from '../interfaces/i-s3-call-limits.js';
import type { IS3ObjectClient } from '../interfaces/i-s3-object-client.js';
import type { IObjectRead } from '../interfaces/i-object-read.js';
import type { IS3ListedObject } from '../interfaces/i-s3-listed-object.js';
import type { IS3PutOptions } from '../interfaces/i-s3-put-options.js';

/** The status S3 answers a failed `If-Match` or `If-None-Match` with (design §1.3 S3-COND). */
const preconditionFailedStatus = 412;

/** The status S3 answers a conditional write with when a concurrent request got in its way. */
const conditionalConflictStatus = 409;

/**
 * The slowest line a limited write still succeeds on, in bytes a millisecond: 2 KB a second for each of the few files that are
 * sent at a time.
 */
const slowestBytesPerMs = 2;

/** The error code of a write with `If-Match` whose key no longer exists; a missing bucket has another code. */
const missingKeyErrorName = 'NoSuchKey';

/**
 * Decides whether an error is S3 refusing a write's condition.
 *
 * @remarks
 * A condition fails with 412; with 409 when a concurrent request got in its way; and with 404 when `If-Match` names a
 * key that is gone (https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html, retrieved
 * 2026-12-29). In all three nothing was written and the caller has to read again.
 *
 * @param error - what the SDK rejected with.
 * @returns whether the write was refused by its condition.
 */
function isConditionRefusal(error: unknown): boolean {
  if (!(error instanceof S3ServiceException)) {
    return false;
  }
  const status = error.$metadata.httpStatusCode;
  return (
    status === preconditionFailedStatus ||
    status === conditionalConflictStatus ||
    error.name === missingKeyErrorName
  );
}

/**
 * Narrows an answer's ETag. An empty one must not pass: the SDK leaves an empty `If-Match` out, so the next write
 * would have no condition.
 *
 * @param etag - the ETag the store answered.
 * @param key - the object's key, for the message.
 * @returns the ETag.
 * @throws Error when the store gave none.
 */
function requireEntityTag(etag: string | undefined, key: string): string {
  if (etag === undefined || etag === '') {
    throw new Error(`The store answered ${key} without an entity tag`);
  }
  return etag;
}

/**
 * Narrows a listed object's modification time, by which publishing decides what is old enough to delete.
 *
 * @param lastModified - the instant the store listed.
 * @param key - the object's key, for the message.
 * @returns the instant.
 * @throws Error when the store gave none.
 */
function requireModificationTime(lastModified: Date | undefined, key: string): Date {
  if (lastModified === undefined) {
    throw new Error(`The store listed ${key} without a modification time`);
  }
  return lastModified;
}

/**
 * Narrows a listed object's size, by which a reader decides whether it may be read into memory.
 *
 * @param size - the size the store listed.
 * @param key - the object's key, for the message.
 * @returns the size in bytes.
 * @throws Error when the store gave none.
 */
function requireSize(size: number | undefined, key: string): number {
  if (size === undefined) {
    throw new Error(`The store listed ${key} without a size`);
  }
  return size;
}

/**
 * The S3 object client over `@aws-sdk/client-s3` (F48, M16 design S-3): the Lambda entry's binding of
 * `IS3ObjectClient`. Nothing on the Workers path imports it.
 *
 * @remarks
 * A key that does not exist answers 404 `NoSuchKey` only when the role also holds `s3:ListBucket`; without it S3
 * answers 403 (raw 12 G3), so a 403 is an access failure and rejects, never a missing object.
 */
export class AwsSdkS3ObjectClient implements IS3ObjectClient {
  /**
   * @param client - the SDK client, built once per cold start with the function's region and role.
   * @param limits - the limits the client was built with, if any. The SDK counts the sending of a body as waiting for the
   *   answer, so a write needs a longer one.
   */
  constructor(
    private readonly client: S3Client,
    private readonly limits?: Pick<IS3CallLimits, 'requestTimeoutMs'>,
  ) {}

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
  async readObjectBytes(bucket: string, key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    try {
      const response = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return Uint8Array.from((await response.Body?.transformToByteArray()) ?? []);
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
      await this.sendPut(bucket, key, body, options);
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
  async writeObject(
    bucket: string,
    key: string,
    body: Uint8Array,
    options: IS3PutOptions,
  ): Promise<string | null> {
    try {
      const response = await this.sendPut(bucket, key, body, options);
      return requireEntityTag(response.ETag, key);
    } catch (error) {
      if (isConditionRefusal(error)) {
        return null;
      }
      throw error;
    }
  }

  /**
   * @inheritdoc
   *
   * @remarks
   * A multipart upload (https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html, retrieved 2026-12-29). One
   * that fails is aborted, so that nobody pays for its parts; one whose process was killed stays until a rule of the bucket
   * ends it.
   */
  async writePieces(
    bucket: string,
    key: string,
    pieces: AsyncIterable<Uint8Array>,
    contentType: string,
  ): Promise<void> {
    const target = { Bucket: bucket, Key: key };
    const { UploadId } = await this.client.send(
      new CreateMultipartUploadCommand({ ...target, ContentType: contentType }),
    );
    const upload = { ...target, UploadId };
    try {
      const parts: CompletedPart[] = [];
      for await (const piece of pieces) {
        const PartNumber = parts.length + 1;
        const { ETag } = await this.client.send(
          new UploadPartCommand({ ...upload, PartNumber, Body: piece }),
        );
        parts.push({ PartNumber, ETag: requireEntityTag(ETag, key) });
      }
      await this.client.send(
        new CompleteMultipartUploadCommand({ ...upload, MultipartUpload: { Parts: parts } }),
      );
    } catch (error) {
      await this.client.send(new AbortMultipartUploadCommand(upload)).catch(() => undefined);
      throw error;
    }
  }

  /** @inheritdoc */
  async listKeys(bucket: string, prefix: string): Promise<string[]> {
    return (await this.listContents(bucket, prefix)).flatMap((object) =>
      object.Key === undefined ? [] : [object.Key],
    );
  }

  /** @inheritdoc */
  async listObjects(bucket: string, prefix: string): Promise<IS3ListedObject[]> {
    return (await this.listContents(bucket, prefix)).flatMap((object) =>
      object.Key === undefined
        ? []
        : [
            {
              key: object.Key,
              etag: requireEntityTag(object.ETag, object.Key),
              modifiedAt: requireModificationTime(object.LastModified, object.Key),
              sizeBytes: requireSize(object.Size, object.Key),
            },
          ],
    );
  }

  /** @inheritdoc */
  async deleteObject(bucket: string, key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }

  /** Sends one put with the media type, cache header and condition it is given. */
  private sendPut(
    bucket: string,
    key: string,
    body: string | Uint8Array,
    options: IS3PutOptions,
  ): Promise<PutObjectCommandOutput> {
    return this.client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: options.contentType,
        CacheControl: options.cacheControl,
        IfMatch: options.ifMatch,
        IfNoneMatch: options.ifNoneMatch,
      }),
      this.limits === undefined
        ? {}
        : {
            requestTimeout: this.limits.requestTimeoutMs + body.length / slowestBytesPerMs,
          },
    );
  }

  /**
   * Lists a prefix's objects across every page: S3 gives at most 1,000 a page, and a next token while more remain
   * (https://docs.aws.amazon.com/AmazonS3/latest/API/API_ListObjectsV2.html, retrieved 2026-12-29).
   */
  private async listContents(bucket: string, prefix: string): Promise<S3Object[]> {
    const contents: S3Object[] = [];
    let continuationToken: string | undefined;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );
      contents.push(...(page.Contents ?? []));
      continuationToken = page.NextContinuationToken;
    } while (continuationToken !== undefined);
    return contents;
  }
}

/**
 * Builds the SDK's client and the adapter over it.
 *
 * @param config - the client's settings, from `readS3ClientConfig`.
 * @param limits - how long a call may take, where somebody waits for it.
 * @returns the adapter.
 */
export function createAwsSdkS3ObjectClient(
  config: S3ClientConfig,
  limits?: Pick<IS3CallLimits, 'requestTimeoutMs'>,
): AwsSdkS3ObjectClient {
  return new AwsSdkS3ObjectClient(new S3Client(config), limits);
}
