import type { IS3StoreVariables } from '../interfaces/i-s3-store-variables.js';
import { runnerEnvironmentVariables } from './runner-environment.constant.js';

/** The standard AWS variable of the region, which serves every store. */
const awsRegionVariable = 'AWS_REGION';

/**
 * The variables of each S3 store, by the store's role (F50 design appendix §B, X-1): one fixed set per store, since the
 * three should have different owners.
 *
 * @remarks
 * The monitor's set keeps the monitor's own rules (F48 M17, G-21): its key pair counts only with an endpoint, and its
 * region is the SDK's to find.
 */
export const s3StoreVariables = {
  /** The store the status page is published to. */
  page: {
    endpoint: 'STAINLEX_STATUS_S3_ENDPOINT',
    accessKeyId: 'STAINLEX_STATUS_S3_ACCESS_KEY_ID',
    secretAccessKey: 'STAINLEX_STATUS_S3_SECRET_ACCESS_KEY',
    region: awsRegionVariable,
    isKeyPairReadWithoutEndpoint: true,
  },
  /** The private store of the status page's backups. */
  backup: {
    endpoint: 'STAINLEX_STATUS_BACKUP_S3_ENDPOINT',
    accessKeyId: 'STAINLEX_STATUS_BACKUP_S3_ACCESS_KEY_ID',
    secretAccessKey: 'STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY',
    region: awsRegionVariable,
    isKeyPairReadWithoutEndpoint: true,
  },
  /** The store of the monitor's run history. */
  monitorHistory: {
    endpoint: runnerEnvironmentVariables.s3Endpoint,
    accessKeyId: runnerEnvironmentVariables.s3AccessKeyId,
    secretAccessKey: runnerEnvironmentVariables.s3SecretAccessKey,
    region: null,
    isKeyPairReadWithoutEndpoint: false,
  },
} as const satisfies Record<string, IS3StoreVariables>;
