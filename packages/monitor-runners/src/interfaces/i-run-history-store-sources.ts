import type { IGcsObjectClient } from './i-gcs-object-client.js';
import type { IS3ObjectClient } from './i-s3-object-client.js';

/**
 * The clients `RoutingRunHistoryStore` builds an object store over (F48 M17, appendix §C.1): core binds the real ones
 * once, a spec binds fakes, so no spec reaches a cloud.
 */
export interface IRunHistoryStoreSources {
  /** The S3 client an `s3://` history is kept through. */
  s3Client: IS3ObjectClient;
  /** The Cloud Storage client a `gs://` history is kept through. */
  gcsClient: IGcsObjectClient;
  /** What a relative directory is resolved against. Absent: the process's directory. */
  startDirectory?: string;
}
