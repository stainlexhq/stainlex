import type { IGcsObjectClient, IS3ObjectClient } from '@stainlex/monitor-runners';

/** What a `RoutingPublishTarget` opens a store with (F50, task 1732). */
export interface IPublishTargetSources {
  /** The client of an `s3://` store, opened with the variables of that store's role. */
  s3Client: IS3ObjectClient;
  /** The client of a `gs://` store. */
  gcsClient: IGcsObjectClient;
  /** What the path of a folder is relative to; the working directory when left out. */
  startDirectory?: string;
}
