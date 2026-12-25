import type { IImportFileSummary, IImportSummary, IInitOutcome } from '@stainlex/core';

/**
 * The `pretty` lines `init` prints before its diagnostic pass: what it imported, the files it wrote,
 * and the diff against the config it wrote beside.
 *
 * @remarks
 * Kept out of `DiagnosticsReporterService`, which is at the file-length cap.
 *
 * @param outcome - what `init` did.
 * @returns the lines, in print order; none when it wrote nothing and found no source.
 */
export function renderInitLines(outcome: IInitOutcome): string[] {
  const written = [outcome.configPath, outcome.workspaceFilePath]
    .filter((path) => path !== null)
    .map((path) => `Wrote ${path}`);
  return [
    ...(outcome.import === null ? [] : renderImportSummaryLines(outcome.import)),
    ...written,
    ...(outcome.diff === null ? [] : [outcome.diff]),
  ];
}

/**
 * The `pretty` lines of an import, which `init` prints before its diagnostic pass (M19 design §3.1
 * step 4): the source, the **Files** section, the
 * **Outside the repository** checklist, and the undo when anything was applied.
 *
 * @param summary - what the import planned or did.
 * @returns the lines, in print order.
 */
function renderImportSummaryLines(summary: IImportSummary): string[] {
  const heading =
    summary.fileChanges.length === 0
      ? `Found the ${summary.source} project; the import changed no file.`
      : `Imported the ${summary.source} project.`;
  const files = summary.fileChanges.map((change) => `  ${renderFileChange(change)}`);
  const checklist = summary.checklist.map(({ location, action }) => `  ${location}: ${action}`);
  return [
    heading,
    'Files:',
    ...(files.length === 0 ? ['  (none)'] : files),
    'Outside the repository:',
    ...(checklist.length === 0 ? ['  (nothing to do)'] : checklist),
    ...renderUndoLines(summary),
  ];
}

/**
 * One line of the **Files** section.
 *
 * @param change - the file change.
 * @returns `write <path>`, `move <path> -> <destination>` or `remove <path>`.
 */
function renderFileChange(change: IImportFileSummary): string {
  return change.destination === null
    ? `${change.kind} ${change.path}`
    : `${change.kind} ${change.path} -> ${change.destination}`;
}

/**
 * The undo, and why the sources were kept when they were.
 *
 * @param summary - what the import did.
 * @returns the lines; none for a preview.
 */
export function renderUndoLines(summary: IImportSummary): string[] {
  const { undo } = summary;
  if (undo === null || undo.commands.length === 0) {
    return [];
  }
  const kept = summary.isSourceRetired
    ? []
    : [
        'The source files were kept because the import has Errors; fix them and run init again to finish.',
      ];
  return [
    ...kept,
    `To undo, before you commit (after it, use git revert), run in ${undo.directory}:`,
    ...undo.commands.map((command) => `  ${command}`),
  ];
}
