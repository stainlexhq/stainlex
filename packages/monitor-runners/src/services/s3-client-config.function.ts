import type { S3ClientConfig } from '@aws-sdk/client-s3';

import { s3StoreVariables } from '../constants/s3-store-variables.constant.js';
import type { IS3StoreVariables } from '../interfaces/i-s3-store-variables.js';

/** The region an S3-compatible store is signed for when none is set (F50 design appendix §B). */
const defaultEndpointRegion = 'auto';

/**
 * Reads the S3 client's settings from a store's variables (F48 M17, design 2 §7.4, G-21; F50, X-1): the endpoint of an
 * S3-compatible store, and its credentials when the store has keys of its own.
 *
 * @remarks
 * The endpoint is the user's own: with none set the SDK keeps the default AWS endpoint and region, and its credential
 * chain unless the store's key pair is read without an endpoint. The monitor's is not, so its result is then empty, as
 * before; a store whose pair is read also follows a bucket to its own region. An endpoint is addressed path-style
 * (`https://host/bucket/key`), which every S3-compatible store accepts. Keys apply only when both are set; one alone is
 * refused, so the AWS credential chain never signs a request in place of a half-set pair.
 *
 * @param variables - the variables that are set, from `IRunnerEnvironment`.
 * @param storeVariables - the names of the store's variables; the monitor's when not given.
 * @returns the settings to build the `S3Client` with.
 * @throws Error naming the one key variable that is missing, never a value, when exactly one of a pair that is read is
 *   set.
 */
export function readS3ClientConfig(
  variables: Readonly<Record<string, string>>,
  storeVariables: IS3StoreVariables = s3StoreVariables.monitorHistory,
): S3ClientConfig {
  const endpoint = variables[storeVariables.endpoint] ?? '';
  if (endpoint !== '') {
    return {
      endpoint,
      forcePathStyle: true,
      ...readEndpointRegion(variables, storeVariables),
      ...readS3Credentials(variables, storeVariables),
    };
  }
  return storeVariables.isKeyPairReadWithoutEndpoint
    ? { followRegionRedirects: true, ...readS3Credentials(variables, storeVariables) }
    : {};
}

/** @returns the `region` requests to the store's endpoint are signed for; empty when the store leaves it to the SDK. */
function readEndpointRegion(
  variables: Readonly<Record<string, string>>,
  storeVariables: IS3StoreVariables,
): S3ClientConfig {
  if (storeVariables.region === null) {
    return {};
  }
  const region = variables[storeVariables.region] ?? '';
  return { region: region === '' ? defaultEndpointRegion : region };
}

/**
 * Reads the store's key pair.
 *
 * @param variables - the variables that are set.
 * @param storeVariables - the names of the store's variables.
 * @returns the pair as `credentials`; empty when neither is set.
 * @throws Error naming the missing variable, never a value, when exactly one is set.
 */
function readS3Credentials(
  variables: Readonly<Record<string, string>>,
  storeVariables: IS3StoreVariables,
): S3ClientConfig {
  const accessKeyId = variables[storeVariables.accessKeyId] ?? '';
  const secretAccessKey = variables[storeVariables.secretAccessKey] ?? '';
  if (accessKeyId === '' && secretAccessKey === '') {
    return {};
  }
  if (accessKeyId === '') {
    throw new Error(`${storeVariables.accessKeyId} is not set: set it with its secret, or neither`);
  }
  if (secretAccessKey === '') {
    throw new Error(
      `${storeVariables.secretAccessKey} is not set: set it with its key id, or neither`,
    );
  }
  return { credentials: { accessKeyId, secretAccessKey } };
}
