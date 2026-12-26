import {
  type IImportFileSummary,
  type IImportSummary,
  type IInitOutcome,
  ImportSource,
  undoShellNames,
} from '@stainlex/core';

/**
 * What `init` prints, under `pretty`, before its diagnostic pass: what it imported and the files it
 * wrote; or, for a project already set up, that it changed nothing (R40).
 *
 * @remarks
 * Kept out of `DiagnosticsReporterService`, which is at the file-length cap.
 *
 * @param outcome - what `init` did.
 * @returns the lines, each ended by a line feed; empty when it wrote nothing and found no source.
 */
export function renderInitText(outcome: IInitOutcome): string {
  const { existingConfigPath } = outcome;
  const lines =
    existingConfigPath === null
      ? [
          ...(outcome.import === null ? [] : renderImportSummaryLines(outcome.import)),
          ...[outcome.configPath, outcome.workspaceFilePath]
            .filter((path) => path !== null)
            .map((path) => `Wrote ${path}`),
        ]
      : [
          `${existingConfigPath} is already the config, so there is nothing to set up. No file was changed.`,
        ];
  return lines.map((line) => `${line}\n`).join('');
}

/**
 * The last line of an `init`: what to do next, true for what it did.
 *
 * @param outcome - what `init` did.
 * @returns the line. A Stainless import with Errors keeps its sources and finishes on a second run;
 *   any other config is written once and then edited.
 */
export function renderNextStepText(outcome: IInitOutcome): string {
  return `Next: ${describeNextStep(outcome)}\n`;
}

/** The next step itself. */
function describeNextStep(outcome: IInitOutcome): string {
  const { unnamedConfigPaths } = outcome;
  if (outcome.existingConfigPath !== null) {
    return `run ${renderCommands('build', unnamedConfigPaths)}.`;
  }
  if (!outcome.isFailing) {
    return `review and commit these changes, then run ${renderCommands('build', unnamedConfigPaths)}.`;
  }
  const { configPath } = outcome;
  if (outcome.import?.source === ImportSource.stainless && !outcome.import.isSourceRetired) {
    return 'fix the Errors above, then run `stainlex init` again to finish; the source files were kept.';
  }
  return configPath === null
    ? 'fix the Errors above, then run `stainlex init` again.'
    : `fix the Errors in ${configPath}, then run ${renderCommands('lint', unnamedConfigPaths)}.`;
}

/**
 * A command as the user types it: once with nothing to name, else once per config discovery does not
 * find by itself.
 *
 * @param command - the subcommand.
 * @param configPaths - the configs to name.
 * @returns the command, or the commands joined with "and", each in backticks.
 */
function renderCommands(command: string, configPaths: readonly string[]): string {
  return configPaths.length === 0
    ? `\`stainlex ${command}\``
    : configPaths.map((path) => `\`stainlex --config ${path} ${command}\``).join(' and ');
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
 * The undo, for the shell its commands are written for.
 *
 * @param summary - what the import did.
 * @returns the lines; none for a preview.
 */
export function renderUndoLines(summary: IImportSummary): string[] {
  const { undo } = summary;
  if (undo === null || undo.commands.length === 0) {
    return [];
  }
  return [
    `To undo, before you commit (after it, use git revert), run in ${undoShellNames[undo.shell]}, in ${undo.directory}:`,
    ...undo.commands.map((command) => `  ${command}`),
  ];
}
