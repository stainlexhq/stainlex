import type { IRunReportStore } from '@stainlex/monitor';

import { isGcsPath } from './gcs-path.function.js';
import { isS3Path } from './s3-location.function.js';

/**
 * Sends each report path to the store that keeps it (F48, M16 task 1040): a `gs://` path to Cloud Storage, an
 * `s3://` path to S3, any other path to disk.
 *
 * @remarks
 * Core builds its parts once, and the report path arrives later in the request, so the choice has to be made per call.
 */
export class RoutingRunReportStore implements IRunReportStore {
  /**
   * @param cloudStore - keeps a `gs://` path.
   * @param s3Store - keeps an `s3://` path.
   * @param fileStore - keeps every other path.
   */
  constructor(
    private readonly cloudStore: IRunReportStore,
    private readonly s3Store: IRunReportStore,
    private readonly fileStore: IRunReportStore,
  ) {}

  /**
   * Writes one report to the store the path belongs to.
   *
   * @param path - where the report goes.
   * @param chunks - the report's text, in order.
   * @returns once that store has written it; rejects as it does.
   */
  write(path: string, chunks: Iterable<string>): Promise<void> {
    return this.storeFor(path).write(path, chunks);
  }

  /**
   * Prunes the reports of the store the directory belongs to.
   *
   * @param directory - where the reports are kept.
   * @param kept - how many of the newest to keep.
   */
  prune(directory: string, kept: number): Promise<void> {
    return this.storeFor(directory).prune(directory, kept);
  }

  private storeFor(path: string): IRunReportStore {
    if (isGcsPath(path)) {
      return this.cloudStore;
    }
    return isS3Path(path) ? this.s3Store : this.fileStore;
  }
}
