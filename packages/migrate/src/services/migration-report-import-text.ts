import { ImportSource } from '../enums/import-source.enum.js';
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
  if (summary.existingConfigPath !== null) {
    return [
      '## Files',
      '',
      `\`${summary.existingConfigPath}\` is already the config, so \`--write\` refuses this import; Findings says what the ${summary.source} project maps to.`,
    ].join('\n');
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
 * The first next step of a run: settle its Errors, or else apply or review its import.
 *
 * @param isFailing - whether the run has an Error or a Fatal.
 * @param summary - the import, or `null` when there is no source.
 * @returns the steps.
 */
export function listFirstSteps(
  isFailing: boolean,
  summary: IImportSummary | null,
): readonly string[] {
  return isFailing ? [describeFailedImport(summary)] : listImportSteps(summary);
}

/**
 * The first next step of a run with an Error, true for what the import did.
 *
 * @param summary - the import, or `null` when there is no source.
 * @returns the step. A foreign import is written once and then edited, while a Stainless one keeps
 *   its sources and finishes on a second run.
 */
function describeFailedImport(summary: IImportSummary | null): string {
  const undo = summary?.undo ?? null;
  const isForeignWritten = undo !== null && summary?.source !== ImportSource.stainless;
  return isForeignWritten
    ? 'Resolve every Error and Fatal in `stainlex.yml`, then run `stainlex lint`.'
    : 'Resolve every Error and Fatal under Findings, then run `stainlex migrate` again.';
}

/**
 * The next steps of a run that passed: apply a previewed import, or review an applied one.
 *
 * @param summary - the import, or `null` when there is no source.
 * @returns the steps; none when nothing is to be applied.
 */
function listImportSteps(summary: IImportSummary | null): readonly string[] {
  if (summary?.existingConfigPath !== null) {
    return [];
  }
  return summary.undo === null
    ? ['Apply the import with `stainlex migrate --write`, or `stainlex init`, which does the same.']
    : ['Review the changes and commit them.'];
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
