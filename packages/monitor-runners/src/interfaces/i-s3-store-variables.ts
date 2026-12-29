/**
 * The variables one S3 store is opened with, and how they are read (F50, task 1732, X-1).
 */
export interface IS3StoreVariables {
  /** The variable of the S3-compatible endpoint; unset, the store is Amazon's. */
  endpoint: string;
  /** The variable of the store's access key id. */
  accessKeyId: string;
  /** The variable of the store's secret access key, paired with `accessKeyId`. */
  secretAccessKey: string;
  /** The variable of the region requests to the store are signed for. */
  region: string;
  /** Whether the SDK finds a region that is not set; else it is `AWS_REGION`, or one that works for the store. */
  isRegionLeftToSdk: boolean;
  /** Whether the key pair is also read when no endpoint is set, for a bucket of Amazon's with keys of its own. */
  isKeyPairReadWithoutEndpoint: boolean;
}
