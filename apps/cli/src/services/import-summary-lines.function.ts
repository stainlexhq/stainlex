import type { IImportFileSummary, IImportSummary } from '@stainlex/core';

/**
 * The `pretty` lines of an import, which `init` prints before its diagnostic pass and `migrate`
 * prints as its preview (M19 design §3.1 step 4, §3.2): the source, the **Files** section, the
 * **Outside the repository** checklist, and the undo when anything was applied.
 *
 * @remarks
 * Kept out of `DiagnosticsReporterService`, which is at the file-length cap.
 *
 * @param summary - what the import planned or did.
 * @param isPreview - whether nothing was applied (`migrate` without `--write`), which the heading says.
 * @returns the lines, in print order.
 */
export function renderImportSummaryLines(summary: IImportSummary, isPreview: boolean): string[] {
  const heading = isPreview
    ? `Would import the ${summary.source} project; nothing was written (pass --write to apply).`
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
function renderUndoLines(summary: IImportSummary): string[] {
  const { undo } = summary;
  if (undo === null) {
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
