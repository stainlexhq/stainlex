import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IRunFailureDetail } from '../interfaces/i-run-failure-detail.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import type { IRunHistorySummaryRead } from '../interfaces/i-run-history-summary-read.js';
import type { IRunHistoryWriteScope } from '../interfaces/i-run-history-write-scope.js';
import { replaceOwnedDocument } from './owned-document-write.function.js';
import { toRunHistoryText } from './run-history-text.function.js';

/**
 * Makes a run's history writes repeatable (F50, appendix 2 §G): a run that writes while its checks go writes the same
 * record, details and summary again, and each write replaces what it wrote before.
 *
 * @remarks
 * A write whose answer was lost counts as the run's own from then on, so the next one replaces it instead of taking it
 * for another run's. The first write of a run is create-only, as it was before F50.
 */
export class RunHistoryWriteService {
  /**
   * Writes the run's record: create-only the first time, over its own after that.
   *
   * @param record - the run's record as it is now.
   * @param scope - the history store, and what the run has written so far, which is brought up to date.
   * @returns the write's outcome; `isConflict` when another run holds the id, and every later write says so again.
   */
  async writeRecord(
    record: IRunHistoryRecord,
    { store, progress }: IRunHistoryWriteScope,
  ): Promise<IMonitorStateWriteOutcome> {
    if (progress.isRecordOwn) {
      return store.replaceRecord(record);
    }
    progress.isRecordOwn = true;
    const outcome = await store.writeRecord(record);
    progress.isRecordOwn = !outcome.isConflict;
    return outcome;
  }

  /**
   * Writes a failed check's detail; one the run tried before and finds there is its own.
   *
   * @param detail - the detail, which stays the same for the whole run.
   * @param scope - the history store, and what the run has written so far, which is brought up to date.
   * @returns the write's outcome.
   */
  async writeFailureDetail(
    detail: IRunFailureDetail,
    { store, progress }: IRunHistoryWriteScope,
  ): Promise<IMonitorStateWriteOutcome> {
    const { name } = detail.check;
    const isTriedBefore = progress.isDetailStoredByName.has(name);
    progress.isDetailStoredByName.set(name, false);
    const outcome = await store.writeFailureDetail(detail);
    const isStored = outcome.isWritten || (isTriedBefore && outcome.isConflict);
    progress.isDetailStoredByName.set(name, isStored);
    return isStored ? { isWritten: true, problem: null, isConflict: false } : outcome;
  }

  /**
   * Reads the location's summary as it was before the run, from the store only once: a later read would hold the run
   * already, and folding the run in again would count it twice.
   *
   * @param location - the run's location.
   * @param scope - the history store, and what the run has written so far, which keeps the read unless the store could
   *   not be reached.
   * @returns the read.
   */
  async readSummaryBefore(
    location: string,
    { store, progress }: IRunHistoryWriteScope,
  ): Promise<IRunHistorySummaryRead> {
    if (progress.summaryBefore !== null) {
      return progress.summaryBefore;
    }
    const read = await store.readSummary(location);
    if (!read.isAccessFailure) {
      progress.summaryBefore = read;
      progress.summary.revision = read.revision;
    }
    return read;
  }

  /**
   * Replaces the location's summary, over the revision the run read or wrote last.
   *
   * @param summary - the summary with the run folded in once.
   * @param scope - the history store, and what the run has written so far, which is brought up to date.
   * @returns the write's outcome.
   */
  writeSummary(
    summary: IRunHistorySummary,
    { store, progress }: IRunHistoryWriteScope,
  ): Promise<IMonitorStateWriteOutcome> {
    return replaceOwnedDocument(
      {
        toText: toRunHistoryText,
        write: (value: IRunHistorySummary, revision) => store.writeSummary(value, revision),
        read: async () => {
          const read = await store.readSummary(summary.location);
          const text = read.summary === null ? null : toRunHistoryText(read.summary);
          return { text, revision: read.revision };
        },
      },
      summary,
      progress.summary,
    );
  }
}
