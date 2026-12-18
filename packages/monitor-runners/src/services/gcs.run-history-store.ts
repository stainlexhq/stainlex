import {
  parseRunFailureDetailText,
  parseRunHistorySummaryText,
  toFailureDetailKey,
  toFailureDetailPrefix,
  toFailureLocationPrefix,
  toRunDayPrefix,
  toRunHistoryText,
  toRunRecordKey,
  toSummaryKey,
  toSummaryPrefix,
  type IMonitorStateWriteOutcome,
  type IRunFailureDetail,
  type IRunHistoryRecord,
  type IRunHistoryStore,
  type IRunHistorySummary,
  type IRunHistorySummaryRead,
} from '@stainlex/monitor';

import { gcsAbsentGeneration } from '../constants/gcp-endpoint.constant.js';
import type { IGcsLocation } from '../interfaces/i-gcs-location.js';
import type { IGcsObjectClient } from '../interfaces/i-gcs-object-client.js';
import { parseGcsPath } from './gcs-path.function.js';

/** A stored history object's name ending. */
const jsonExtension = '.json';

/** The problem of a `--history` that is not a `gs://` bucket path. */
const notGcsPathProblem = 'the history path is not a gs:// path of a bucket';

/** How many objects one prune deletes at a time, so a day of runs is not 1,440 calls at once. */
const deleteBatchSize = 20;

/**
 * Keeps the run history as Cloud Storage objects (F48 M17, task 1212, appendix §C.1), for the Cloud Run runner.
 *
 * @remarks
 * The history sits at `gs://<bucket>/<prefix>/history/...`, the keys of `run-history-key.function.ts`, so the bytes
 * equal the file store's. A record or failure detail is written with `ifGenerationMatch=0`, create-only; the summary
 * carries the generation it was read at as `ifGenerationMatch`, as `GcsMonitorStateStore` does, so a run that lost a race
 * writes nothing and answers `isConflict`. Nothing rejects into the run: a failed call is a problem, or an access
 * failure on a read.
 */
export class GcsRunHistoryStore implements IRunHistoryStore {
  private readonly root: IGcsLocation | null;
  /** What every object name starts with: the `--history` prefix and its slash, or nothing. */
  private readonly namePrefix: string;

  /**
   * @param client - makes the Cloud Storage calls.
   * @param history - the `gs://<bucket>/<prefix>` the run history sits under.
   */
  constructor(
    private readonly client: IGcsObjectClient,
    history: string,
  ) {
    this.root = parseGcsPath(history);
    this.namePrefix = this.root === null || this.root.name === '' ? '' : `${this.root.name}/`;
  }

  /** {@inheritDoc IRunHistoryStore.writeRecord} */
  writeRecord(record: IRunHistoryRecord): Promise<IMonitorStateWriteOutcome> {
    return this.write(toRunRecordKey(record), toRunHistoryText(record), gcsAbsentGeneration);
  }

  /** {@inheritDoc IRunHistoryStore.writeFailureDetail} */
  writeFailureDetail(detail: IRunFailureDetail): Promise<IMonitorStateWriteOutcome> {
    return this.write(toFailureDetailKey(detail), toRunHistoryText(detail), gcsAbsentGeneration);
  }

  /** {@inheritDoc IRunHistoryStore.readSummary} */
  async readSummary(location: string): Promise<IRunHistorySummaryRead> {
    if (this.root === null) {
      return this.toAccessFailure(notGcsPathProblem);
    }
    const object = await this.client.read(this.root.bucket, this.toName(toSummaryKey(location)));
    if (object.problem !== null) {
      return this.toAccessFailure(object.problem);
    }
    if (object.text === null) {
      return { summary: null, problem: null, revision: null, isAccessFailure: false };
    }
    return { ...parseRunHistorySummaryText(object.text, location), revision: object.generation };
  }

  /** {@inheritDoc IRunHistoryStore.listSummaries} */
  async listSummaries(): Promise<IRunHistorySummaryRead[]> {
    const prefix = toSummaryPrefix();
    const names = await this.listNamesOrNone(prefix);
    return Promise.all(
      names
        .filter((name) => name.endsWith(jsonExtension))
        .map((name) => this.readSummary(name.slice(prefix.length, -jsonExtension.length))),
    );
  }

  /** {@inheritDoc IRunHistoryStore.writeSummary} */
  writeSummary(
    summary: IRunHistorySummary,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    return this.write(
      toSummaryKey(summary.location),
      toRunHistoryText(summary),
      revision ?? gcsAbsentGeneration,
    );
  }

  /** {@inheritDoc IRunHistoryStore.readFailureDetails} */
  async readFailureDetails(
    location: string,
    check: string,
    kept: number,
  ): Promise<IRunFailureDetail[]> {
    const names = await this.listNamesOrNone(toFailureDetailPrefix(location, check));
    const newest = names
      .filter((name) => name.endsWith(jsonExtension))
      .reverse()
      .slice(0, kept);
    const objects = await Promise.all(newest.map((name) => this.readText(name)));
    return objects
      .map((text) => (text === null ? null : parseRunFailureDetailText(text)))
      .filter((detail): detail is IRunFailureDetail => detail !== null);
  }

  /** {@inheritDoc IRunHistoryStore.prune} */
  async prune(location: string, before: string, failureDetailKept: number): Promise<void> {
    const dayPrefix = toRunDayPrefix(location);
    const oldRuns = (await this.listNames(dayPrefix)).filter(
      (name) => name.slice(dayPrefix.length, dayPrefix.length + before.length) < before,
    );
    const failurePrefix = toFailureLocationPrefix(location);
    const failures = await this.listNames(failurePrefix);
    const byCheck = new Map<string, string[]>();
    for (const name of failures) {
      const check = name.slice(failurePrefix.length).split('/')[0] ?? '';
      byCheck.set(check, [...(byCheck.get(check) ?? []), name]);
    }
    const oldFailures = [...byCheck.values()].flatMap((names) =>
      names.slice(0, Math.max(0, names.length - failureDetailKept)),
    );
    await this.deleteAll([...oldRuns, ...oldFailures]);
  }

  /** Writes one object under a precondition on its generation; a failed precondition is a conflict. */
  private async write(
    key: string,
    body: string,
    ifGenerationMatch: string,
  ): Promise<IMonitorStateWriteOutcome> {
    if (this.root === null) {
      return { isWritten: false, problem: notGcsPathProblem, isConflict: false };
    }
    const result = await this.client.write({
      bucket: this.root.bucket,
      name: this.toName(key),
      body,
      contentType: 'application/json',
      ifGenerationMatch,
    });
    return {
      isWritten: result.isWritten,
      problem: result.problem,
      isConflict: result.isPreconditionFailed,
    };
  }

  /** The history keys under a key prefix, sorted oldest first; rejects when the listing fails. */
  private async listNames(keyPrefix: string): Promise<string[]> {
    if (this.root === null) {
      return [];
    }
    const names = await this.client.list(this.root.bucket, this.toName(keyPrefix));
    return names.map((name) => this.toKey(name)).sort();
  }

  /** As `listNames`, but a failed listing gives none, so a read for the dashboard never rejects. */
  private async listNamesOrNone(keyPrefix: string): Promise<string[]> {
    try {
      return await this.listNames(keyPrefix);
    } catch {
      return [];
    }
  }

  /** The text of a history object by key; `null` when it is missing or cannot be read. */
  private async readText(key: string): Promise<string | null> {
    if (this.root === null) {
      return null;
    }
    const object = await this.client.read(this.root.bucket, this.toName(key));
    return object.problem === null ? object.text : null;
  }

  /** Deletes history objects by key, a few at a time; rejects when one cannot be deleted. */
  private async deleteAll(keys: string[]): Promise<void> {
    const root = this.root;
    if (root === null) {
      return;
    }
    for (let start = 0; start < keys.length; start += deleteBatchSize) {
      await Promise.all(
        keys
          .slice(start, start + deleteBatchSize)
          .map((key) => this.client.delete(root.bucket, this.toName(key))),
      );
    }
  }

  private toAccessFailure(problem: string): IRunHistorySummaryRead {
    return { summary: null, problem, revision: null, isAccessFailure: true };
  }

  /** The object name of a history key. */
  private toName(key: string): string {
    return `${this.namePrefix}${key}`;
  }

  /** The history key of an object name. */
  private toKey(name: string): string {
    return name.slice(this.namePrefix.length);
  }
}
