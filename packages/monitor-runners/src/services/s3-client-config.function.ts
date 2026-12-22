import type { S3ClientConfig } from '@aws-sdk/client-s3';

import { runnerEnvironmentVariables } from '../constants/runner-environment.constant.js';

/**
 * Reads the S3 client's settings from the runner's variables (F48 M17, design 2 §7.4, G-21): the endpoint of an
 * S3-compatible store, and its credentials when the store has keys of its own.
 *
 * @remarks
 * The endpoint is the user's own: with none set the result is empty, so the SDK keeps the default AWS endpoint, region
 * and credential chain, as before. An endpoint is addressed path-style (`https://host/bucket/key`), which every
 * S3-compatible store accepts. Keys apply only when both are set; one alone is ignored.
 *
 * @param variables - the runner's variables, from `IRunnerEnvironment`.
 * @returns the settings to build the `S3Client` with.
 */
export function readS3ClientConfig(variables: Readonly<Record<string, string>>): S3ClientConfig {
  const endpoint = variables[runnerEnvironmentVariables.s3Endpoint] ?? '';
  if (endpoint === '') {
    return {};
  }
  const accessKeyId = variables[runnerEnvironmentVariables.s3AccessKeyId] ?? '';
  const secretAccessKey = variables[runnerEnvironmentVariables.s3SecretAccessKey] ?? '';
  const hasKeys = accessKeyId !== '' && secretAccessKey !== '';
  return {
    endpoint,
    forcePathStyle: true,
    ...(hasKeys ? { credentials: { accessKeyId, secretAccessKey } } : {}),
  };
}
