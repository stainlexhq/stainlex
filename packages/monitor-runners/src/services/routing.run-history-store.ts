import {
  FileRunHistoryStore,
  type IMonitorStateWriteOutcome,
  type IRunFailureDetail,
  type IRunHistoryRecord,
  type IRunHistoryStore,
  type IRunHistorySummary,
  type IRunHistorySummaryRead,
} from '@stainlex/monitor';

import type { IRunHistoryStoreSources } from '../interfaces/i-run-history-store-sources.js';
import { isS3HistoryLocation } from './run-history-location.function.js';
import { parseS3Location } from './s3-location.function.js';
import { S3RunHistoryStore } from './s3.run-history-store.js';

/**
 * Keeps the run history of one `--history` in the store its form names (F48 M17, appendix §C.1): an
 * `s3://<bucket>/<prefix>` path in S3, any other value on disk. Core binds it as `createRunHistoryStore`, so the CLI's
 * `run`, `daemon` and `serve` (Cloud Run) all route the same way.
 *
 * @remarks
 * The store is chosen once, when the run builds it from its history value; every call then goes to that store. The
 * value was checked by `requireRunHistoryLocation` before the run started, so building never throws in a run.
 */
export class RoutingRunHistoryStore implements IRunHistoryStore {
  private readonly target: IRunHistoryStore;

  /**
   * @param history - the checked `--history` or `STAINLEX_MONITOR_HISTORY` value.
   * @param sources - the clients an object store is built over.
   */
  constructor(history: string, sources: IRunHistoryStoreSources) {
    this.target = isS3HistoryLocation(history)
      ? new S3RunHistoryStore(sources.s3Client, parseS3Location(history))
      : new FileRunHistoryStore(history);
  }

  /** @inheritdoc */
  writeRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    return this.target.writeRecord(record);
  }

  /** @inheritdoc */
  writeFailureDetail(detail: IRunFailureDetail): Promise<IMonitorStateWriteOutcome> {
    return this.target.writeFailureDetail(detail);
  }

  /** @inheritdoc */
  readSummary(location: string): Promise<IRunHistorySummaryRead> {
    return this.target.readSummary(location);
  }

  /** @inheritdoc */
  listSummaries(): Promise<IRunHistorySummaryRead[]> {
    return this.target.listSummaries();
  }

  /** @inheritdoc */
  writeSummary(
    summary: IRunHistorySummary,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    return this.target.writeSummary(summary, revision);
  }

  /** @inheritdoc */
  readFailureDetails(location: string, check: string, kept: number): Promise<IRunFailureDetail[]> {
    return this.target.readFailureDetails(location, check, kept);
  }

  /** @inheritdoc */
  prune(location: string, before: string, failureDetailKept: number): Promise<void> {
    return this.target.prune(location, before, failureDetailKept);
  }
}
