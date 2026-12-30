import {
  alertClaimsKept,
  ClaimCreateOutcome,
  parseAlertClaimText,
  parseCheckDayText,
  parseRunFailureDetailText,
  parseRunHistorySummaryText,
  parseStatusFeedText,
  toCheckDayKey,
  toCheckDayPrefix,
  toCheckDayText,
  toClaimKey,
  toClaimPrefix,
  toClaimsPrefix,
  toFailureDetailKey,
  toFailureDetailPrefix,
  toFailureLocationPrefix,
  toRunDayPrefix,
  toRunRecordKey,
  toSummaryKey,
  toSummaryPrefix,
  toRunHistoryText,
  toStatusFeedKey,
  toStatusFeedText,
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

import type { IObjectRead } from '../interfaces/i-object-read.js';
import type { IObjectReplacement } from '../interfaces/i-object-replacement.js';
import {
  selectKeysBeyondKept,
  selectStaleDayKeys,
  selectStaleHistoryKeys,
} from './run-history-prune.function.js';

/** A stored history object's key suffix. */
const jsonSuffix = '.json';

/** What a failure reads as, with the cause's name and message and never an object's content. */
const describeFailure = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : 'the request failed';

/**
 * The run history in an object store (F48 M17, appendix §C.1): what the S3 and R2 stores share, so each adapter is only
 * its provider's five object calls.
 *
 * @remarks
 * Every key is the shared history key under the store's `keyPrefix`, so the bytes and the layout are the file store's.
 * Writes answer their outcome and never reject, so history never fails a run. The summary's revision is the object's
 * ETag; it is kept even when the content cannot be parsed, so the replace that heals it is still conditioned.
 *
 * The quorum's claims (design 2 §7.5, appendix §C.3) are objects under `history/claims/<check>/`, created through the
 * adapter's create-only `createObject`: S3's `If-None-Match: *` (S3-COND) and Cloud Storage's `ifGenerationMatch=0`,
 * so of several locations creating one `seq` exactly one succeeds. An adapter whose write is not create-only answers
 * `unavailable` from `createClaim` instead.
 */
export abstract class ObjectRunHistoryStore implements IRunHistoryStore, IAlertClaimStore {
  /** @param keyPrefix - the keys' prefix in the bucket: empty, or ending in `/`. */
  protected constructor(private readonly keyPrefix: string) {}

  /**
   * Writes an object that must not exist yet.
   *
   * @param key - the full object key.
   * @param text - the text to keep.
   * @returns `true` once written; `false` when the key already exists. Other failures reject.
   */
  protected abstract createObject(key: string, text: string): Promise<boolean>;

  /**
   * Replaces an object, conditioned on the revision read.
   *
   * @param key - the full object key.
   * @param text - the text to keep.
   * @param revision - the ETag read, or `null` when the summary was missing: then the key must still be missing.
   * @returns whether it was written, not when the object changed since it was read or is written too often, and its new
   *   revision. Other failures reject.
   */
  protected abstract replaceObject(
    key: string,
    text: string,
    revision: string | null,
  ): Promise<IObjectReplacement>;

  /**
   * Writes an object whatever is there.
   *
   * @param key - the full object key.
   * @param text - the text to keep.
   * @returns once written; a failure rejects.
   */
  protected abstract overwriteObject(key: string, text: string): Promise<void>;

  /**
   * Reads an object.
   *
   * @param key - the full object key.
   * @returns the text and ETag; `null` when the key does not exist. Other failures reject.
   */
  protected abstract readObjectText(key: string): Promise<IObjectRead | null>;

  /**
   * Lists every key under a prefix.
   *
   * @param prefix - the full key prefix.
   * @returns the full keys, across every page.
   */
  protected abstract listObjectKeys(prefix: string): Promise<string[]>;

  /**
   * Deletes objects; an absent key is not an error.
   *
   * @param keys - the full keys.
   */
  protected abstract deleteObjects(keys: string[]): Promise<void>;

  /** {@inheritDoc IRunHistoryStore.writeRecord} */
  writeRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    return this.create(toRunRecordKey(record), toRunHistoryText(record));
  }

  /** {@inheritDoc IRunHistoryStore.replaceRecord} */
  replaceRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    return this.overwrite(toRunRecordKey(record), toRunHistoryText(record));
  }

  /** {@inheritDoc IRunHistoryStore.writeFailureDetail} */
  writeFailureDetail(detail: IRunFailureDetail): Promise<IMonitorStateWriteOutcome> {
    return this.create(toFailureDetailKey(detail), toRunHistoryText(detail));
  }

  /** {@inheritDoc IRunHistoryStore.readSummary} */
  async readSummary(location: string): Promise<IRunHistorySummaryRead> {
    let read: IObjectRead | null;
    try {
      read = await this.readObjectText(this.toObjectKey(toSummaryKey(location)));
    } catch (error) {
      return {
        summary: null,
        problem: describeFailure(error),
        revision: null,
        isAccessFailure: true,
      };
    }
    if (read === null) {
      return { summary: null, problem: null, revision: null, isAccessFailure: false };
    }
    return { ...parseRunHistorySummaryText(read.text, location), revision: read.etag };
  }

  /** {@inheritDoc IRunHistoryStore.listSummaries} */
  async listSummaries(): Promise<IRunHistorySummaryRead[]> {
    const prefix = toSummaryPrefix();
    let keys: string[];
    try {
      keys = (await this.listRelativeKeys(prefix)).filter((key) => key.endsWith(jsonSuffix));
    } catch (error) {
      const problem = `the summaries cannot be listed: ${describeFailure(error)}`;
      return [{ summary: null, problem, revision: null, isAccessFailure: true }];
    }
    return Promise.all(
      keys.sort().map((key) => this.readSummary(key.slice(prefix.length, -jsonSuffix.length))),
    );
  }

  /** {@inheritDoc IRunHistoryStore.writeSummary} */
  writeSummary(
    summary: IRunHistorySummary,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    return this.replace(toSummaryKey(summary.location), toRunHistoryText(summary), revision);
  }

  /** {@inheritDoc IRunHistoryStore.readDay} */
  async readDay(location: string, date: string): Promise<ICheckDayRead> {
    const missing = { date, day: null, problem: null, revision: null, isAccessFailure: false };
    try {
      const read = await this.readObjectText(this.toObjectKey(toCheckDayKey(location, date)));
      return read === null ? missing : parseCheckDayText(read.text, date, read.etag);
    } catch (error) {
      return { ...missing, problem: describeFailure(error), isAccessFailure: true };
    }
  }

  /** {@inheritDoc IRunHistoryStore.readDays} */
  async readDays(location: string, firstDate: string, lastDate: string): Promise<ICheckDayRead[]> {
    const prefix = toCheckDayPrefix(location);
    let keys: string[];
    try {
      keys = await this.listRelativeKeys(prefix);
    } catch (error) {
      const problem = `the daily files cannot be listed: ${describeFailure(error)}`;
      return [{ date: firstDate, day: null, problem, revision: null, isAccessFailure: true }];
    }
    const dates = keys
      .filter((key) => key.endsWith(jsonSuffix))
      .map((key) => key.slice(prefix.length, -jsonSuffix.length))
      .filter((date) => date >= firstDate && date <= lastDate)
      .sort();
    return Promise.all(dates.map((date) => this.readDay(location, date)));
  }

  /** {@inheritDoc IRunHistoryStore.writeDay} */
  writeDay(
    location: string,
    date: string,
    day: ICheckDay,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    return this.replace(toCheckDayKey(location, date), toCheckDayText(day), revision);
  }

  /** {@inheritDoc IRunHistoryStore.readFeed} */
  async readFeed(location: string): Promise<IStatusFeedRead> {
    try {
      const read = await this.readObjectText(this.toObjectKey(toStatusFeedKey(location)));
      return read === null
        ? { feed: null, problem: null, isAccessFailure: false }
        : parseStatusFeedText(read.text, location);
    } catch (error) {
      return { feed: null, problem: describeFailure(error), isAccessFailure: true };
    }
  }

  /** {@inheritDoc IRunHistoryStore.writeFeed} */
  writeFeed(feed: IStatusFeed): Promise<IMonitorStateWriteOutcome> {
    return this.overwrite(toStatusFeedKey(feed.location), toStatusFeedText(feed));
  }

  /** {@inheritDoc IRunHistoryStore.readFailureDetails} */
  async readFailureDetails(
    location: string,
    check: string,
    kept: number,
  ): Promise<IRunFailureDetail[]> {
    let listed: string[];
    try {
      listed = await this.listRelativeKeys(toFailureDetailPrefix(location, check));
    } catch {
      return [];
    }
    const newest = listed
      .filter((key) => key.endsWith(jsonSuffix))
      .sort()
      .reverse()
      .slice(0, kept);
    const reads = await Promise.all(
      newest.map((key) => this.readObjectText(this.toObjectKey(key)).catch(() => null)),
    );
    return reads
      .map((read) => (read === null ? null : parseRunFailureDetailText(read.text)))
      .filter((detail): detail is IRunFailureDetail => detail !== null);
  }

  /** {@inheritDoc IRunHistoryStore.prune} */
  async prune(
    location: string,
    before: string,
    failureDetailKept: number,
    daysBefore: string,
  ): Promise<void> {
    const [runKeys, failureKeys, claimKeys, dayKeys] = await Promise.all([
      this.listRelativeKeys(toRunDayPrefix(location)),
      this.listRelativeKeys(toFailureLocationPrefix(location)),
      this.listRelativeKeys(toClaimsPrefix()),
      this.listRelativeKeys(toCheckDayPrefix(location)),
    ]);
    const stale = [
      ...selectStaleHistoryKeys(runKeys, failureKeys, location, { before, failureDetailKept }),
      ...selectKeysBeyondKept(claimKeys, toClaimsPrefix(), alertClaimsKept),
      ...selectStaleDayKeys(dayKeys, location, daysBefore),
    ];
    await this.deleteObjects(stale.map((key) => this.toObjectKey(key)));
  }

  /** {@inheritDoc IAlertClaimStore.latestClaim} */
  async latestClaim(check: string): Promise<IAlertClaim | null> {
    const [newest] = await this.listClaimKeysNewestFirst(check);
    if (newest === undefined) {
      return null;
    }
    const read = await this.readObjectText(this.toObjectKey(newest));
    const claim = read === null ? null : parseAlertClaimText(read.text, check);
    if (claim === null) {
      throw new Error(`${newest} is not a readable claim of ${check}`);
    }
    return claim;
  }

  /** {@inheritDoc IAlertClaimStore.readClaims} */
  async readClaims(check: string, kept: number): Promise<IAlertClaim[]> {
    const keys = await this.listClaimKeysNewestFirst(check).catch((): string[] => []);
    const reads = await Promise.all(
      keys
        .slice(0, kept)
        .map((key) => this.readObjectText(this.toObjectKey(key)).catch(() => null)),
    );
    return reads
      .map((read) => (read === null ? null : parseAlertClaimText(read.text, check)))
      .filter((claim): claim is IAlertClaim => claim !== null);
  }

  /** {@inheritDoc IAlertClaimStore.createClaim} */
  async createClaim(claim: IAlertClaim): Promise<ClaimCreateOutcome> {
    const outcome = await this.create(toClaimKey(claim), toRunHistoryText(claim));
    if (outcome.isWritten) {
      return ClaimCreateOutcome.created;
    }
    return outcome.isConflict ? ClaimCreateOutcome.exists : ClaimCreateOutcome.unavailable;
  }

  /** A check's claim keys, as history keys, newest first: the zero-padded `seq` sorts them. */
  private async listClaimKeysNewestFirst(check: string): Promise<string[]> {
    const keys = await this.listRelativeKeys(toClaimPrefix(check));
    return keys
      .filter((key) => key.endsWith(jsonSuffix))
      .sort()
      .reverse();
  }

  /** Writes an object whatever is there, answering the outcome. */
  private async overwrite(key: string, text: string): Promise<IMonitorStateWriteOutcome> {
    try {
      await this.overwriteObject(this.toObjectKey(key), text);
      return { isWritten: true, problem: null, isConflict: false };
    } catch (error) {
      return { isWritten: false, problem: describeFailure(error), isConflict: false };
    }
  }

  /** Replaces an object over the revision read, answering the outcome. */
  private async replace(
    key: string,
    text: string,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    try {
      const replaced = await this.replaceObject(this.toObjectKey(key), text, revision);
      if (replaced.isThrottled === true) {
        const problem = `the store takes no more writes of ${key} for now`;
        return { isWritten: false, problem, isConflict: false, isThrottled: true };
      }
      return replaced.isWritten
        ? { isWritten: true, problem: null, isConflict: false, revision: replaced.revision }
        : { isWritten: false, problem: `${key} changed since it was read`, isConflict: true };
    } catch (error) {
      return { isWritten: false, problem: describeFailure(error), isConflict: false };
    }
  }

  /** Writes a create-only object, answering the outcome. */
  private async create(key: string, text: string): Promise<IMonitorStateWriteOutcome> {
    try {
      const isWritten = await this.createObject(this.toObjectKey(key), text);
      return isWritten
        ? { isWritten: true, problem: null, isConflict: false }
        : { isWritten: false, problem: `${key} already exists`, isConflict: true };
    } catch (error) {
      return { isWritten: false, problem: describeFailure(error), isConflict: false };
    }
  }

  /** The keys under a history key prefix, as history keys (without the store's `keyPrefix`). */
  private async listRelativeKeys(prefix: string): Promise<string[]> {
    const keys = await this.listObjectKeys(this.toObjectKey(prefix));
    return keys.map((key) => key.slice(this.keyPrefix.length));
  }

  /** A history key's object key. */
  private toObjectKey(key: string): string {
    return `${this.keyPrefix}${key}`;
  }
}
