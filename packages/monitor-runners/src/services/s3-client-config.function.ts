import type { S3ClientConfig } from '@aws-sdk/client-s3';

import { runnerEnvironmentVariables } from '../constants/runner-environment.constant.js';

/**
 * Reads the S3 client's settings from the runner's variables (F48 M17, design 2 §7.4, G-21): the endpoint of an
 * S3-compatible store, and its credentials when the store has keys of its own.
 *
 * @remarks
 * The endpoint is the user's own: with none set the result is empty, so the SDK keeps the default AWS endpoint, region
 * and credential chain, as before. An endpoint is addressed path-style (`https://host/bucket/key`), which every
 * S3-compatible store accepts. Keys apply only when both are set; one alone is refused, so the AWS credential chain
 * never signs a request for the third-party endpoint.
 *
 * @param variables - the runner's variables, from `IRunnerEnvironment`.
 * @returns the settings to build the `S3Client` with.
 * @throws Error naming the one key variable that is missing, never a value, when exactly one of the pair is set.
 */
export function readS3ClientConfig(variables: Readonly<Record<string, string>>): S3ClientConfig {
  const endpoint = variables[runnerEnvironmentVariables.s3Endpoint] ?? '';
  if (endpoint === '') {
    return {};
  }
  return { endpoint, forcePathStyle: true, ...readS3Credentials(variables) };
}

/**
 * Reads the store's key pair.
 *
 * @param variables - the runner's variables.
 * @returns the pair as `credentials`; empty when neither is set.
 * @throws Error naming the missing variable, never a value, when exactly one is set.
 */
function readS3Credentials(variables: Readonly<Record<string, string>>): S3ClientConfig {
  const accessKeyId = variables[runnerEnvironmentVariables.s3AccessKeyId] ?? '';
  const secretAccessKey = variables[runnerEnvironmentVariables.s3SecretAccessKey] ?? '';
  if (accessKeyId === '' && secretAccessKey === '') {
    return {};
  }
  if (accessKeyId === '') {
    throw new Error(
      `${runnerEnvironmentVariables.s3AccessKeyId} is not set: set it with its secret, or neither`,
    );
  }
  if (secretAccessKey === '') {
    throw new Error(
      `${runnerEnvironmentVariables.s3SecretAccessKey} is not set: set it with its key id, or neither`,
    );
  }
  return { credentials: { accessKeyId, secretAccessKey } };
}
