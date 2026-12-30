import type { IS3StoreVariables } from '../interfaces/i-s3-store-variables.js';
import { runnerEnvironmentVariables } from './runner-environment.constant.js';

/** The standard AWS variable of the region, which serves every store of the status page without one of its own. */
export const awsRegionVariable = 'AWS_REGION';

/**
 * The variables of the monitor's run history, as the monitor itself reads them (F48 M17, G-21): the key pair counts only
 * with an endpoint, and a region that is not set is the SDK's to find.
 */
export const monitorS3StoreVariables = {
  endpoint: runnerEnvironmentVariables.s3Endpoint,
  accessKeyId: runnerEnvironmentVariables.s3AccessKeyId,
  secretAccessKey: runnerEnvironmentVariables.s3SecretAccessKey,
  region: runnerEnvironmentVariables.s3Region,
  isRegionLeftToSdk: true,
  isKeyPairReadWithoutEndpoint: false,
} as const satisfies IS3StoreVariables;

/**
 * The variables of each S3 store of the status page, by the store's role (F50 design appendix §B, X-1): one fixed set per store, since the
 * three should have different owners.
 */
export const s3StoreVariables = {
  /** The store the status page is published to. */
  page: {
    endpoint: 'STAINLEX_STATUS_S3_ENDPOINT',
    accessKeyId: 'STAINLEX_STATUS_S3_ACCESS_KEY_ID',
    secretAccessKey: 'STAINLEX_STATUS_S3_SECRET_ACCESS_KEY',
    region: 'STAINLEX_STATUS_S3_REGION',
    isRegionLeftToSdk: false,
    isKeyPairReadWithoutEndpoint: true,
  },
  /** The private store of the status page's backups. */
  backup: {
    endpoint: 'STAINLEX_STATUS_BACKUP_S3_ENDPOINT',
    accessKeyId: 'STAINLEX_STATUS_BACKUP_S3_ACCESS_KEY_ID',
    secretAccessKey: 'STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY',
    region: 'STAINLEX_STATUS_BACKUP_S3_REGION',
    isRegionLeftToSdk: false,
    isKeyPairReadWithoutEndpoint: true,
  },
  /** The store of the monitor's run history, which the status page only reads. */
  monitorHistory: { ...monitorS3StoreVariables, isRegionLeftToSdk: false },
} as const satisfies Record<string, IS3StoreVariables>;
