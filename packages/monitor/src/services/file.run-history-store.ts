import { link, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IRunFailureDetail } from '../interfaces/i-run-failure-detail.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import type { IRunHistorySummaryRead } from '../interfaces/i-run-history-summary-read.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import { writeFileAtomically } from './atomic-file-write.function.js';
import {
  toFailureDetailKey,
  toFailureDetailPrefix,
  toFailureLocationPrefix,
  toRunDayPrefix,
  toRunRecordKey,
  toSummaryKey,
  toSummaryPrefix,
} from './run-history-key.function.js';
import {
  parseRunFailureDetailText,
  parseRunHistorySummaryText,
  toRunHistoryText,
} from './run-history-text.function.js';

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
 * create-only and never half a file. The summary is written to `<file>.tmp` and renamed. A file has no revision, so the
 * one passed is ignored (each location is the only writer of its summary, design §4.5). Writes answer their outcome
 * and reads answer what they could read; neither rejects, so history never fails a run or the dashboard. Only `prune`
 * rejects, with the file system's error, for retention (task 1214) to report.
 */
export class FileRunHistoryStore implements IRunHistoryStore {
  /** @param directory - the `--history` directory; the `history/` folder is created below it when missing. */
  constructor(private readonly directory: string) {}

  /** {@inheritDoc IRunHistoryStore.writeRecord} */
  writeRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    return this.createFile(toRunRecordKey(record), toRunHistoryText(record));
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
  async writeSummary(
    summary: IRunHistorySummary,
    _revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    try {
      await writeFileAtomically(this.toPath(toSummaryKey(summary.location)), [
        toRunHistoryText(summary),
      ]);
      return { isWritten: true, problem: null, isConflict: false };
    } catch (error) {
      return { isWritten: false, problem: describeError(error), isConflict: false };
    }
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
  async prune(location: string, before: string, failureDetailKept: number): Promise<void> {
    const dayPrefix = toRunDayPrefix(location);
    const oldDays = (await this.listNames(dayPrefix)).filter((day) => day < before);
    const checks = await this.listNames(toFailureLocationPrefix(location));
    const oldDetails = await Promise.all(
      checks.map(async (check) => {
        const prefix = toFailureDetailPrefix(location, check);
        const names = (await this.listNames(prefix)).filter((name) => name.endsWith(jsonExtension));
        return names
          .slice(0, Math.max(0, names.length - failureDetailKept))
          .map((name) => `${prefix}${name}`);
      }),
    );
    await Promise.all(
      [...oldDays.map((day) => `${dayPrefix}${day}`), ...oldDetails.flat()].map((key) =>
        rm(this.toPath(key), { recursive: true, force: true }),
      ),
    );
  }

  /** Writes a file create-only: to `<file>.tmp`, then hard-linked into place, failing when the file exists. */
  private async createFile(key: string, text: string): Promise<IMonitorStateWriteOutcome> {
    const path = this.toPath(key);
    const temporaryPath = `${path}.tmp`;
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
