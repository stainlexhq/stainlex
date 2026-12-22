import type { IR2Bucket } from './i-r2-bucket.js';

/** The R2 bindings one Workers invocation runs over (F48, M16 appendix §D.2; M17 appendix §C.1). */
export interface IWorkersBuckets {
  /** `STAINLEX_MONITOR_REPORT_BUCKET`: the reports. */
  reportBucket: IR2Bucket;
  /** `STAINLEX_MONITOR_HISTORY_BUCKET`: the run history; `undefined` when the deploy does not bind it. */
  historyBucket: IR2Bucket | undefined;
}
