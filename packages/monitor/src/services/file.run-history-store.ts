import { link, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { ClaimCreateOutcome } from '../enums/claim-create-outcome.enum.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';
import type { ICheckDay } from '../interfaces/i-check-day.js';
import type { ICheckDayRead } from '../interfaces/i-check-day-read.js';
import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IRunFailureDetail } from '../interfaces/i-run-failure-detail.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import type { IRunHistorySummaryRead } from '../interfaces/i-run-history-summary-read.js';
import type { IStatusFeed } from '../interfaces/i-status-feed.js';
import type { IStatusFeedRead } from '../interfaces/i-status-feed-read.js';
import type { IAlertClaimStore } from '../ports/alert-claim-store.port.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import { writeFileAtomically } from './atomic-file-write.function.js';
import { parseCheckDayText, toCheckDayText } from './check-day-text.function.js';
import { replaceFileAtRevision, toFileRevision } from './conditional-file-write.function.js';
import { alertClaimsKept } from '../constants/quorum.constant.js';
import {
  toCheckDayKey,
  toCheckDayPrefix,
  toClaimKey,
  toClaimPrefix,
  toClaimsPrefix,
  toFailureDetailKey,
  toFailureDetailPrefix,
  toFailureLocationPrefix,
  toRunDayPrefix,
  toRunRecordKey,
  toStatusFeedKey,
  toSummaryKey,
  toSummaryPrefix,
} from './run-history-key.function.js';
import {
  parseAlertClaimText,
  parseRunFailureDetailText,
  parseRunHistorySummaryText,
  toRunHistoryText,
} from './run-history-text.function.js';
import { parseStatusFeedText, toStatusFeedText } from './status-feed-text.function.js';

/** A stored history object's file extension. */
const jsonExtension = '.json';

/** Whether a file system error is the one a missing file or folder gives. */
function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** Whether a file system error is the one an existing file gives to a create-only write. */
function isExisting(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST';
}

/** The error's message, never the content being written. */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Keeps the run history as files under the `--history` directory (F48 M17, appendix §C.1): the CLI's and the
 * daemon's `IRunHistoryStore`.
 *
 * @remarks
 * A record or failure detail is written to `<file>.tmp` and hard-linked into place, which fails when the file exists:
 * create-only and never half a file. The summary, and a record its
 * own run replaces, are written to `<file>.tmp` and renamed. A file has no revision, so the
 * one passed is ignored (each location is the only writer of its summary, design §4.5); a daily file's is made from its
 * text, so that two runs counting on one day never lose each other's (F50, appendix 2 §G). Writes answer their outcome
 * and reads answer what they could read; neither rejects, so history never fails a run or the dashboard. Only `prune`
 * rejects, with the file system's error, for retention (task 1214) to report.
 *
 * It is also the CLI's and the daemon's `IAlertClaimStore` (design 2 §7.5): a claim is created with the same
 * create-only hard link, which fails with `EEXIST` when another location created that `seq` first, as an `O_EXCL`
 * (`wx`) open would, and a reader never sees half a claim.
 */
export class FileRunHistoryStore implements IRunHistoryStore, IAlertClaimStore {
  /** @param directory - the `--history` directory; the `history/` folder is created below it when missing. */
  constructor(private readonly directory: string) {}

  /** {@inheritDoc IRunHistoryStore.writeRecord} */
  writeRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    return this.createFile(toRunRecordKey(record), toRunHistoryText(record));
  }

  /** {@inheritDoc IRunHistoryStore.replaceRecord} */
  replaceRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    return this.replaceFile(toRunRecordKey(record), toRunHistoryText(record));
  }

  /** {@inheritDoc IRunHistoryStore.writeFailureDetail} */
  writeFailureDetail(detail: IRunFailureDetail): Promise<IMonitorStateWriteOutcome> {
    return this.createFile(toFailureDetailKey(detail), toRunHistoryText(detail));
  }

  /** {@inheritDoc IRunHistoryStore.readSummary} */
  async readSummary(location: string): Promise<IRunHistorySummaryRead> {
    let text: string;
    try {
      text = await readFile(this.toPath(toSummaryKey(location)), 'utf8');
    } catch (error) {
      const isAbsent = isMissing(error);
      return {
        summary: null,
        problem: isAbsent ? null : describeError(error),
        revision: null,
        isAccessFailure: !isAbsent,
      };
    }
    return parseRunHistorySummaryText(text, location);
  }

  /** {@inheritDoc IRunHistoryStore.listSummaries} */
  async listSummaries(): Promise<IRunHistorySummaryRead[]> {
    let names: string[];
    try {
      names = await this.listNames(toSummaryPrefix());
    } catch (error) {
      const problem = `the summaries cannot be listed: ${describeError(error)}`;
      return [{ summary: null, problem, revision: null, isAccessFailure: true }];
    }
    return Promise.all(
      names
        .filter((name) => name.endsWith(jsonExtension))
        .map((name) => this.readSummary(name.slice(0, -jsonExtension.length))),
    );
  }

  /** {@inheritDoc IRunHistoryStore.writeSummary} */
  writeSummary(
    summary: IRunHistorySummary,
    _revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    return this.replaceFile(toSummaryKey(summary.location), toRunHistoryText(summary));
  }

  /** {@inheritDoc IRunHistoryStore.readDay} */
  async readDay(location: string, date: string): Promise<ICheckDayRead> {
    try {
      const text = await readFile(this.toPath(toCheckDayKey(location, date)), 'utf8');
      return parseCheckDayText(text, date, toFileRevision(text));
    } catch (error) {
      const isAbsent = isMissing(error);
      const problem = isAbsent ? null : describeError(error);
      return { date, day: null, problem, revision: null, isAccessFailure: !isAbsent };
    }
  }

  /** {@inheritDoc IRunHistoryStore.readDays} */
  async readDays(location: string, firstDate: string, lastDate: string): Promise<ICheckDayRead[]> {
    let names: string[];
    try {
      names = await this.listNames(toCheckDayPrefix(location));
    } catch (error) {
      const problem = `the daily files cannot be listed: ${describeError(error)}`;
      return [{ date: firstDate, day: null, problem, revision: null, isAccessFailure: true }];
    }
    const dates = names
      .filter((name) => name.endsWith(jsonExtension))
      .map((name) => name.slice(0, -jsonExtension.length))
      .filter((date) => date >= firstDate && date <= lastDate);
    return Promise.all(dates.map((date) => this.readDay(location, date)));
  }

  /** {@inheritDoc IRunHistoryStore.writeDay} */
  writeDay(
    location: string,
    date: string,
    day: ICheckDay,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    const path = this.toPath(toCheckDayKey(location, date));
    return replaceFileAtRevision(path, toCheckDayText(day), revision);
  }

  /** {@inheritDoc IRunHistoryStore.readFeed} */
  async readFeed(location: string): Promise<IStatusFeedRead> {
    try {
      const text = await readFile(this.toPath(toStatusFeedKey(location)), 'utf8');
      return parseStatusFeedText(text, location);
    } catch (error) {
      const isAbsent = isMissing(error);
      const problem = isAbsent ? null : describeError(error);
      return { feed: null, problem, isAccessFailure: !isAbsent };
    }
  }

  /** {@inheritDoc IRunHistoryStore.writeFeed} */
  writeFeed(feed: IStatusFeed): Promise<IMonitorStateWriteOutcome> {
    return this.replaceFile(toStatusFeedKey(feed.location), toStatusFeedText(feed));
  }

  /** {@inheritDoc IRunHistoryStore.readFailureDetails} */
  async readFailureDetails(
    location: string,
    check: string,
    kept: number,
  ): Promise<IRunFailureDetail[]> {
    const prefix = toFailureDetailPrefix(location, check);
    const names = await this.listNames(prefix).catch((): string[] => []);
    const newest = names
      .filter((name) => name.endsWith(jsonExtension))
      .reverse()
      .slice(0, kept);
    const texts = await Promise.all(
      newest.map((name) =>
        readFile(this.toPath(`${prefix}${name}`), 'utf8').catch((): string => ''),
      ),
    );
    return texts
      .map(parseRunFailureDetailText)
      .filter((detail): detail is IRunFailureDetail => detail !== null);
  }

  /** {@inheritDoc IRunHistoryStore.prune} */
  async prune(
    location: string,
    before: string,
    failureDetailKept: number,
    daysBefore: string,
  ): Promise<void> {
    const [oldRuns, oldDays, oldDetails, oldClaims] = await Promise.all([
      this.listBefore(toRunDayPrefix(location), before),
      this.listBefore(toCheckDayPrefix(location), daysBefore),
      this.listBeyondKept(
        toFailureLocationPrefix(location),
        (check) => toFailureDetailPrefix(location, check),
        failureDetailKept,
      ),
      this.listBeyondKept(toClaimsPrefix(), toClaimPrefix, alertClaimsKept),
    ]);
    await Promise.all(
      [...oldRuns, ...oldDays, ...oldDetails, ...oldClaims].map((key) =>
        rm(this.toPath(key), { recursive: true, force: true }),
      ),
    );
  }

  /** The keys directly under a prefix whose name, which starts with a UTC day, is of a day before `date`. */
  private async listBefore(prefix: string, date: string): Promise<string[]> {
    const names = await this.listNames(prefix);
    return names.filter((name) => name < date).map((name) => `${prefix}${name}`);
  }

  /**
   * The keys beyond the newest `kept` in each folder under a root: per check, its older failure details or claims
   * (both name their files oldest first).
   */
  private async listBeyondKept(
    root: string,
    toFolderPrefix: (folder: string) => string,
    kept: number,
  ): Promise<string[]> {
    const folders = await this.listNames(root);
    const lists = await Promise.all(
      folders.map(async (folder) => {
        const prefix = toFolderPrefix(folder);
        const names = (await this.listNames(prefix)).filter((name) => name.endsWith(jsonExtension));
        return names.slice(0, Math.max(0, names.length - kept)).map((name) => `${prefix}${name}`);
      }),
    );
    return lists.flat();
  }

  /** {@inheritDoc IAlertClaimStore.latestClaim} */
  async latestClaim(check: string): Promise<IAlertClaim | null> {
    const prefix = toClaimPrefix(check);
    const newest = (await this.listNames(prefix))
      .filter((name) => name.endsWith(jsonExtension))
      .at(-1);
    if (newest === undefined) {
      return null;
    }
    const claim = parseAlertClaimText(
      await readFile(this.toPath(`${prefix}${newest}`), 'utf8'),
      check,
    );
    if (claim === null) {
      throw new Error(`${prefix}${newest} is not a claim of ${check}`);
    }
    return claim;
  }

  /** {@inheritDoc IAlertClaimStore.readClaims} */
  async readClaims(check: string, kept: number): Promise<IAlertClaim[]> {
    const prefix = toClaimPrefix(check);
    const names = await this.listNames(prefix).catch((): string[] => []);
    const newest = names
      .filter((name) => name.endsWith(jsonExtension))
      .reverse()
      .slice(0, kept);
    const texts = await Promise.all(
      newest.map((name) =>
        readFile(this.toPath(`${prefix}${name}`), 'utf8').catch((): string => ''),
      ),
    );
    return texts
      .map((text) => parseAlertClaimText(text, check))
      .filter((claim): claim is IAlertClaim => claim !== null);
  }

  /** {@inheritDoc IAlertClaimStore.createClaim} */
  async createClaim(claim: IAlertClaim): Promise<ClaimCreateOutcome> {
    const outcome = await this.createFile(
      toClaimKey(claim),
      toRunHistoryText(claim),
      `.${claim.runId}.tmp`,
    );
    if (outcome.isWritten) {
      return ClaimCreateOutcome.created;
    }
    return outcome.isConflict ? ClaimCreateOutcome.exists : ClaimCreateOutcome.unavailable;
  }

  /** Replaces a file whole, creating it when it is missing. */
  private async replaceFile(key: string, text: string): Promise<IMonitorStateWriteOutcome> {
    try {
      await writeFileAtomically(this.toPath(key), [text]);
      return { isWritten: true, problem: null, isConflict: false };
    } catch (error) {
      return { isWritten: false, problem: describeError(error), isConflict: false };
    }
  }

  /**
   * Writes a file create-only: to `<file><temporarySuffix>`, then hard-linked into place, failing when the file exists.
   * Writers racing for one key each pass their own suffix, so no writer removes another's temporary file.
   */
  private async createFile(
    key: string,
    text: string,
    temporarySuffix = '.tmp',
  ): Promise<IMonitorStateWriteOutcome> {
    const path = this.toPath(key);
    const temporaryPath = `${path}${temporarySuffix}`;
    try {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(temporaryPath, text, { encoding: 'utf8' });
      await link(temporaryPath, path);
      return { isWritten: true, problem: null, isConflict: false };
    } catch (error) {
      const isConflict = isExisting(error);
      const problem = isConflict ? `${key} already exists` : describeError(error);
      return { isWritten: false, problem, isConflict };
    } finally {
      // A leftover temporary file never undoes a written record: the next create-only write replaces it.
      await rm(temporaryPath, { force: true }).catch(() => undefined);
    }
  }

  /** The names directly under a key prefix, sorted; empty when the folder is missing. */
  private async listNames(prefix: string): Promise<string[]> {
    try {
      return (await readdir(this.toPath(prefix))).sort();
    } catch (error) {
      if (isMissing(error)) {
        return [];
      }
      throw error;
    }
  }

  /** A key's path under the `--history` directory. */
  private toPath(key: string): string {
    return join(this.directory, ...key.split('/').filter((segment) => segment !== ''));
  }
}
