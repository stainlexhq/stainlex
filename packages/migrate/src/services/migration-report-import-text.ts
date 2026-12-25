import type { IImportFileSummary } from '../interfaces/i-import-file-summary.js';
import type { IImportSummary } from '../interfaces/i-import-summary.js';

/** What the report says when there is no source to import (M19 design §3.2). */
const nothingToMigrateLine = 'Nothing to migrate: `stainlex.yml` is the config.';

/**
 * Writes the import sections of the `migrate` report (M19 design §3.2): **Files**, each write, move
 * and removal, and **Outside the repository**, the checklist; or the one line that says there is
 * nothing to migrate.
 *
 * @param summary - what the import planned or did, or `null` when there is no source.
 * @returns the Markdown sections, without a trailing line feed.
 * @remarks Kept out of `MigrationReportService`, which is near the file-length cap.
 */
export function renderImportSections(summary: IImportSummary | null): string {
  if (summary === null) {
    return nothingToMigrateLine;
  }
  const verb = summary.undo === null ? 'would change' : 'changed';
  const files = summary.fileChanges.map((change) => `- ${renderFileChange(change)}`);
  const checklist = summary.checklist.map(({ location, action }) => `- \`${location}\`: ${action}`);
  return [
    '## Files',
    '',
    `The ${summary.source} import ${verb} these files.`,
    '',
    ...(files.length === 0 ? ['None.'] : files),
    '',
    '## Outside the repository',
    '',
    ...(checklist.length === 0 ? ['Nothing to do.'] : checklist),
  ].join('\n');
}

/**
 * One line of the **Files** section.
 *
 * @param change - the file change.
 * @returns the kind and the path, and a move's destination.
 */
function renderFileChange(change: IImportFileSummary): string {
  return change.destination === null
    ? `${change.kind} \`${change.path}\``
    : `${change.kind} \`${change.path}\` to \`${change.destination}\``;
}
