import type { IObjectPrefix } from './i-object-prefix.js';

/** The address of an object store, `s3://<bucket>/<prefix>` or `gs://<bucket>/<prefix>`, in its parts (F50, §B). */
export interface IStoreAddress extends IObjectPrefix {
  /** `s3` for S3 and every store that speaks its protocol, `gs` for Cloud Storage. */
  scheme: 's3' | 'gs';
}
