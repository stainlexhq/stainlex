import { resolve } from 'node:path';

import {
  FileRunHistoryStore,
  type ClaimCreateOutcome,
  type IAlertClaim,
  type IAlertClaimStore,
  type ICheckDay,
  type ICheckDayRead,
  type IMonitorStateWriteOutcome,
  type IRunFailureDetail,
  type IRunHistoryRecord,
  type IRunHistoryStore,
  type IRunHistorySummary,
  type IRunHistorySummaryRead,
  type IStatusFeed,
  type IStatusFeedRead,
} from '@stainlex/monitor';

import type { IRunHistoryStoreSources } from '../interfaces/i-run-history-store-sources.js';
import { GcsRunHistoryStore } from './gcs.run-history-store.js';
import { isGcsPath } from './gcs-path.function.js';
import { isS3HistoryLocation, parseS3HistoryLocation } from './run-history-location.function.js';
import { S3RunHistoryStore } from './s3.run-history-store.js';

/**
 * Keeps the run history of one `--history` in the store its form names (F48 M17, appendix §C.1): an
 * `s3://<bucket>/<prefix>` path in S3, a `gs://<bucket>/<prefix>` path in Cloud Storage, any other value on disk. Core binds it as `createRunHistoryStore`, so the CLI's
 * `run`, `daemon` and `serve` (Cloud Run) all route the same way.
 *
 * @remarks
 * The store is chosen once, when the run builds it from its history value; every call then goes to that store. The
 * value was checked by `requireRunHistoryLocation` before the run started, so building never throws in a run.
 */
export class RoutingRunHistoryStore implements IRunHistoryStore, IAlertClaimStore {
  private readonly target: IRunHistoryStore & IAlertClaimStore;

  /**
   * @param history - the checked `--history` or `STAINLEX_MONITOR_HISTORY` value.
   * @param sources - the clients an object store is built over.
   */
  constructor(history: string, sources: IRunHistoryStoreSources) {
    this.target = RoutingRunHistoryStore.selectStore(history, sources);
  }

  /**
   * Builds the store a history value's form names.
   *
   * @param history - the checked history value.
   * @param sources - the clients an object store is built over.
   * @returns the S3, Cloud Storage or file store.
   */
  private static selectStore(
    history: string,
    sources: IRunHistoryStoreSources,
  ): IRunHistoryStore & IAlertClaimStore {
    if (isS3HistoryLocation(history)) {
      return new S3RunHistoryStore(sources.s3Client, parseS3HistoryLocation(history));
    }
    if (isGcsPath(history)) {
      return new GcsRunHistoryStore(sources.gcsClient, history);
    }
    return new FileRunHistoryStore(resolve(sources.startDirectory ?? '.', history));
  }

  /** @inheritdoc */
  writeRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    return this.target.writeRecord(record);
  }

  /** @inheritdoc */
  replaceRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    return this.target.replaceRecord(record);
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
  readDay(location: string, date: string): Promise<ICheckDayRead> {
    return this.target.readDay(location, date);
  }

  /** @inheritdoc */
  readDays(location: string, firstDate: string, lastDate: string): Promise<ICheckDayRead[]> {
    return this.target.readDays(location, firstDate, lastDate);
  }

  /** @inheritdoc */
  writeDay(
    location: string,
    date: string,
    day: ICheckDay,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    return this.target.writeDay(location, date, day, revision);
  }

  /** @inheritdoc */
  readFeed(location: string): Promise<IStatusFeedRead> {
    return this.target.readFeed(location);
  }

  /** @inheritdoc */
  writeFeed(feed: IStatusFeed): Promise<IMonitorStateWriteOutcome> {
    return this.target.writeFeed(feed);
  }

  /** @inheritdoc */
  readFailureDetails(location: string, check: string, kept: number): Promise<IRunFailureDetail[]> {
    return this.target.readFailureDetails(location, check, kept);
  }

  /** @inheritdoc */
  prune(
    location: string,
    before: string,
    failureDetailKept: number,
    daysBefore: string,
  ): Promise<void> {
    return this.target.prune(location, before, failureDetailKept, daysBefore);
  }

  /** @inheritdoc */
  latestClaim(check: string): Promise<IAlertClaim | null> {
    return this.target.latestClaim(check);
  }

  /** @inheritdoc */
  readClaims(check: string, kept: number): Promise<IAlertClaim[]> {
    return this.target.readClaims(check, kept);
  }

  /** @inheritdoc */
  createClaim(claim: IAlertClaim): Promise<ClaimCreateOutcome> {
    return this.target.createClaim(claim);
  }
}
