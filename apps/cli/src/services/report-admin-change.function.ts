import { cliResultSchemaVersion } from '@stainlex/core';

import { statusAdminWords } from '../constants/status-admin-words.constant.js';
import { statusCommandWords } from '../constants/status-command-words.constant.js';
import type { IAdminStatusChange } from '../interfaces/i-admin-status-change.js';
import type { IStatusChangeJsonReport } from '../interfaces/i-status-change-json-report.js';
import {
  describeHiddenStatus,
  describeOnPage,
  findChangeSubject,
  listNextCommands,
} from './describe-status-change.function.js';

/**
 * Says what came of a change through the admin, in the words of a change without it.
 *
 * @param change - the change.
 * @returns the lines.
 */
export function describeAdminChange(change: IAdminStatusChange): string[] {
  const { adminArguments, change: file, isSaved, page, publicAddress } = change;
  const { publishingProblem: problem } = change;
  const indent = (line: string): string => `  ${line.replaceAll('\n', '\n  ')}`;
  const onPage = page === null ? [] : describeOnPage(file, page, change.updateId).map(indent);
  if (!isSaved) return [statusCommandWords.dryRun, ...onPage];
  const next = page === null ? [] : listNextCommands(file, page, adminArguments).map(indent);
  return [
    ...[
      problem === null
        ? statusAdminWords.saved(publicAddress)
        : statusAdminWords.savedOnly(problem),
    ],
    ...[...onPage, ...listAdminNotes(change)],
    ...(next.length === 0 ? [] : [statusCommandWords.next, ...next]),
  ];
}

/**
 * Builds the JSON document of a change through the admin: the same keys as without it.
 *
 * @param change - the change.
 * @returns the document.
 */
export function toAdminChangeJsonReport(change: IAdminStatusChange): IStatusChangeJsonReport {
  const { adminAddress, change: file, isSaved, page, publicAddress, readBack } = change;
  const { publishingProblem: problem } = change;
  const subject = page === null ? { event: null, components: [] } : findChangeSubject(file, page);
  return {
    ...{ schemaVersion: cliResultSchemaVersion, storeAddress: null, adminAddress },
    // The admin publishes a moment later, and only a look at the page can tell that it has.
    ...{ isRecorded: isSaved, isPublished: false, result: null, publicAddress },
    ...{ change: file, readBack, ...subject, overallStatus: page?.overallStatus ?? null },
    notes: isSaved
      ? [
          ...(problem === null ? [] : [statusAdminWords.savedOnly(problem)]),
          ...listAdminNotes(change),
        ]
      : [],
    // The admin writes the files, so no command can name them.
    ...{
      plannedKeys: isSaved ? null : [],
      drill: null,
      waitingFileIds: [],
      error: null,
      diagnostics: [],
    },
  };
}

/** @returns what a person should know after a change. */
function listAdminNotes({ change, page, peopleTold }: IAdminStatusChange): string[] {
  const { savedUnseen, told } = statusAdminWords;
  const seen = page === null ? [savedUnseen] : describeHiddenStatus(change, page);
  return [...seen, told(peopleTold)];
}
