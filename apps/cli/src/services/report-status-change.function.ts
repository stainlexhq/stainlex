import { cliResultSchemaVersion } from '@stainlex/core';
import { type ISiteModel, ModelTooNewException, PublishResult } from '@stainlex/status';

import { statusCommandWords } from '../constants/status-command-words.constant.js';
import type { IReportedStatusChange } from '../interfaces/i-reported-status-change.js';
import type { IStatusChangeJsonReport } from '../interfaces/i-status-change-json-report.js';
import type { IStatusChangeResult } from '../interfaces/i-status-change-result.js';
import {
  describeOnPage,
  findChangeSubject,
  listChangeNotes,
  listNextCommands,
} from './describe-status-change.function.js';

/** The part of the report that needs the page. */
type ReportedPage = Pick<
  IStatusChangeJsonReport,
  'event' | 'components' | 'overallStatus' | 'notes'
>;

/**
 * Finds out whether readers see a change.
 *
 * @param result - what came of it.
 * @returns whether they do; true for a dry run too, as nothing went wrong.
 */
export function isChangeShown({
  file,
  plannedKeys,
  publication,
  waitingFileIds,
}: IStatusChangeResult): boolean {
  if (plannedKeys !== null) return true;
  const isPublished = publication !== null && publication.result !== PublishResult.overtaken;
  return isPublished && !waitingFileIds.includes(file.id);
}

/**
 * Says why readers do not see a change that is on record, and what to do.
 *
 * @param change - the change.
 * @returns the lines.
 */
export function describeUnshownChange({ result, store }: IReportedStatusChange): string[] {
  const { failure, file, waitingFileIds } = result;
  const words = statusCommandWords;
  if (waitingFileIds.includes(file.id)) return [words.onRecord, words.notFitting];
  const reason = failure?.message ?? words.overtaken;
  // Then the reason names the line to run, with the other version.
  const isTooOld = failure instanceof ModelTooNewException;
  const line = isTooOld ? [] : [words.toShow(store.publishLine)];
  return [words.onRecord, `${words.notShown} ${reason}`, ...line];
}

/**
 * Says what readers see of a change, or would see, and how to go on.
 *
 * @param change - the change.
 * @param page - the page with it.
 * @param isDrill - whether to list what a drill would write.
 * @returns the lines.
 */
export function describeShownChange(
  { result, store }: IReportedStatusChange,
  page: ISiteModel,
  isDrill: boolean,
): string[] {
  const words = statusCommandWords;
  const { file, plannedKeys, publicAddress, waitingFileIds } = result;
  const indent = (line: string): string => `  ${line.replaceAll('\n', '\n  ')}`;
  const onPage = describeOnPage(file, page).map(indent);
  if (plannedKeys !== null) {
    const planned = [words.drill, words.drillWould, ...plannedKeys.map(indent)];
    const intro = isDrill ? [...planned, words.drillKey, words.drillPage] : [words.dryRun];
    return [...intro, ...onPage];
  }
  const next = listNextCommands(file, page, store.storeArguments).map(indent);
  return [
    ...[words.published(publicAddress), ...onPage],
    ...listChangeNotes(file, page, waitingFileIds),
    ...(next.length === 0 ? [] : [words.next, ...next]),
  ];
}

/**
 * Builds the JSON document of a change.
 *
 * @param change - the change.
 * @returns the document.
 */
export function toChangeJsonReport(change: IReportedStatusChange): IStatusChangeJsonReport {
  const { readBack, result, store } = change;
  const { file, plannedKeys, publicAddress, publication, waitingFileIds } = result;
  const isShown = isChangeShown(result);
  const isRecorded = plannedKeys === null;
  return {
    ...{ schemaVersion: cliResultSchemaVersion, storeAddress: store.storeAddress },
    ...{ isRecorded, isPublished: isRecorded && isShown, result: publication?.result ?? null },
    ...{ publicAddress, change: file, readBack, ...describeReportedPage(result) },
    ...{ plannedKeys, waitingFileIds },
    error: isShown ? null : describeUnshownChange(change).join(' '),
    diagnostics: [...store.diagnostics, ...(publication?.diagnostics ?? [])],
  };
}

/** @returns what the page shows with the change; nothing when it was not published. */
function describeReportedPage(result: IStatusChangeResult): ReportedPage {
  const { file, page, plannedKeys, waitingFileIds } = result;
  if (page === null) return { event: null, components: [], overallStatus: null, notes: [] };
  const isWritten = plannedKeys === null && isChangeShown(result);
  return {
    ...findChangeSubject(file, page),
    overallStatus: page.overallStatus,
    notes: isWritten ? listChangeNotes(file, page, waitingFileIds) : [],
  };
}
