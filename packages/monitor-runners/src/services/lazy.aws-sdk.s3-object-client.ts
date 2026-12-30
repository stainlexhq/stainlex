import type { S3ClientConfig } from '@aws-sdk/client-s3';

import { monitorS3StoreVariables } from '../constants/s3-store-variables.constant.js';
import type { IObjectRead } from '../interfaces/i-object-read.js';
import type { IS3CallLimits } from '../interfaces/i-s3-call-limits.js';
import type { IS3ListedObject } from '../interfaces/i-s3-listed-object.js';
import type { IS3ObjectClient } from '../interfaces/i-s3-object-client.js';
import type { IS3PutOptions } from '../interfaces/i-s3-put-options.js';
import type { IS3StoreVariables } from '../interfaces/i-s3-store-variables.js';
import type { IRunnerEnvironment } from '../ports/runner-environment.port.js';
import type * as s3Adapter from './aws-sdk.s3-object-client.js';
import { readS3ClientConfig } from './s3-client-config.function.js';

/**
 * How long nothing may move on a line, in milliseconds, once an answer has begun. On a slow line much of a body can wait in the
 * system's own buffer, so this is long.
 */
const silentLineTimeoutMs = 60_000;

/** @returns the SDK's settings for the limits. Without the last one the SDK only logs that a call takes too long. */
function toLimitConfig(limits: IS3CallLimits | undefined): S3ClientConfig {
  if (limits === undefined) {
    return {};
  }
  const { maxAttempts, requestTimeoutMs } = limits;
  return {
    maxAttempts,
    requestHandler: {
      connectionTimeout: requestTimeoutMs,
      requestTimeout: requestTimeoutMs,
      socketTimeout: silentLineTimeoutMs,
      throwOnRequestTimeout: true,
    },
  };
}

/**
 * Imports the adapter over the AWS SDK's S3 client, and the SDK with it. Node keeps them, so an early call spares a
 * later one the files.
 *
 * @returns the adapter's module.
 * @remarks
 * The SDK is imported by the adapter, never here: it is CommonJS, and in the CLI's split bundle an `import()` of a
 * CommonJS package has no named exports.
 */
export function loadAwsS3Adapter(): Promise<typeof s3Adapter> {
  return import('./aws-sdk.s3-object-client.js');
}

/**
 * The S3 object client that loads `@aws-sdk/client-s3` on its first call (F48 M17, R39), so the CLI parses the SDK
 * only when a run uses an `s3://` history, never for `generate` or a file-only run.
 *
 * @remarks
 * The SDK client is built with the credentials and region of the environment, as the Lambda entry builds its own, and
 * with the S3-compatible endpoint and keys the store's own variables name (G-21; F50, X-1): the monitor's unless another
 * set of `s3StoreVariables` is given.
 * A half-set key pair is refused the same way, naming the missing variable, before any request is built or sent.
 * When the import fails, the first call rejects and so does every later one, which the history service reads as an
 * unwritable history and fails open.
 */
export class LazyAwsSdkS3ObjectClient implements IS3ObjectClient {
  private loaded: Promise<IS3ObjectClient> | null = null;

  /**
   * @param environment - where the client reads the store's variables from, when the SDK first loads.
   * @param storeVariables - the names of the store's variables; the monitor's when not given.
   * @param limits - how long a call may take; the SDK's own patience, which has no end, when not given.
   */
  constructor(
    private readonly environment: IRunnerEnvironment,
    private readonly storeVariables: IS3StoreVariables = monitorS3StoreVariables,
    private readonly limits?: IS3CallLimits,
  ) {}

  /** @inheritdoc */
  async getObject(bucket: string, key: string): Promise<string | null> {
    return (await this.load()).getObject(bucket, key);
  }

  /** @inheritdoc */
  async putObject(bucket: string, key: string, body: string, contentType: string): Promise<void> {
    await (await this.load()).putObject(bucket, key, body, contentType);
  }

  /** @inheritdoc */
  async readObject(bucket: string, key: string): Promise<IObjectRead | null> {
    return (await this.load()).readObject(bucket, key);
  }

  /** @inheritdoc */
  async readObjectBytes(bucket: string, key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    return (await this.load()).readObjectBytes(bucket, key);
  }

  /** @inheritdoc */
  async putObjectIf(
    bucket: string,
    key: string,
    body: string,
    options: IS3PutOptions,
  ): Promise<boolean> {
    return (await this.load()).putObjectIf(bucket, key, body, options);
  }

  /** @inheritdoc */
  async writeObject(
    bucket: string,
    key: string,
    body: Uint8Array,
    options: IS3PutOptions,
  ): Promise<string | null> {
    return (await this.load()).writeObject(bucket, key, body, options);
  }

  /** @inheritdoc */
  async writePieces(
    bucket: string,
    key: string,
    pieces: AsyncIterable<Uint8Array>,
    contentType: string,
  ): Promise<void> {
    await (await this.load()).writePieces(bucket, key, pieces, contentType);
  }

  /** @inheritdoc */
  async listKeys(bucket: string, prefix: string): Promise<string[]> {
    return (await this.load()).listKeys(bucket, prefix);
  }

  /** @inheritdoc */
  async listObjects(bucket: string, prefix: string): Promise<IS3ListedObject[]> {
    return (await this.load()).listObjects(bucket, prefix);
  }

  /** @inheritdoc */
  async deleteObject(bucket: string, key: string): Promise<void> {
    await (await this.load()).deleteObject(bucket, key);
  }

  /**
   * Imports the SDK and builds the client, once.
   *
   * @returns the SDK-backed client; the same promise on every call.
   */
  private load(): Promise<IS3ObjectClient> {
    this.loaded ??= loadAwsS3Adapter().then(({ createAwsSdkS3ObjectClient }) =>
      createAwsSdkS3ObjectClient(
        {
          ...readS3ClientConfig(this.environment.read(), this.storeVariables),
          ...toLimitConfig(this.limits),
        },
        this.limits,
      ),
    );
    return this.loaded;
  }
}
