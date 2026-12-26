import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IDiagnostic,
  type IDiagnosticLocation,
} from '@stainlex/diagnostics';
import { type IKeptScaffold, ownedFileRecordName, toLfText } from '@stainlex/writer-kit';

import type { IKeptScaffoldReport } from '../interfaces/i-kept-scaffold-report.js';
import { toHalfWrittenScaffoldDiagnostic } from './half-written-scaffold-diagnostic.function.js';

/** A finding about a file of the site comes from no line of the spec or the config. */
const noLocation: IDiagnosticLocation = { spec: null, config: null, surface: null };

/**
 * Reports the scaffold files a target did not write because the user has them (M20 task 1554).
 *
 * @remarks
 * Only a file that differs from what stainlex writes is reported. Every rebuild keeps the whole
 * scaffold, so naming the untouched files would raise the same Note on every build and say nothing.
 */
export class ScaffoldReportService {
  /**
   * Raises a `Docs/ScaffoldKept` Warning per half-written file, one Note naming the user's own versions
   * and the files the user deleted, then what the target finds in them (`IScaffoldRule.inspectKept`).
   *
   * @param target - the target whose scaffold it is.
   * @param scaffolds - the scaffold files that were not written, and which of them an interrupted
   *   build may have left half written; the Note leaves those out.
   * @param collector - receives the findings.
   */
  report(
    target: string,
    { keptScaffolds, halfWrittenScaffoldPaths }: IKeptScaffoldReport,
    collector: DiagnosticCollector,
  ): void {
    for (const path of halfWrittenScaffoldPaths) {
      collector.add(toHalfWrittenScaffoldDiagnostic(target, path));
    }
    const deletedPaths = keptScaffolds
      .filter(({ isDeletedByUser }) => isDeletedByUser)
      .map(({ file }) => file.path);
    const changedPaths = keptScaffolds
      .filter(({ isDeletedByUser }) => !isDeletedByUser)
      .filter((kept) => toLfText(this.readUserText(kept) ?? '') !== kept.file.content)
      .map(({ file }) => file.path)
      .filter((path) => !halfWrittenScaffoldPaths.includes(path));
    if (changedPaths.length + deletedPaths.length > 0) {
      collector.add(this.toKeptNote(target, changedPaths, deletedPaths));
    }
    for (const kept of keptScaffolds) {
      const text = this.readUserText(kept);
      const findings = text === null ? [] : (kept.file.scaffold?.inspectKept?.(text) ?? []);
      findings.forEach((finding) => {
        collector.add({ ...finding, location: noLocation, target });
      });
    }
  }

  /** Reads the user's text without the byte order mark some Windows editors write. */
  private readUserText({ text }: IKeptScaffold): string | null {
    return text === null ? null : text.replace(/^\uFEFF/, '');
  }

  /** Describes the files the user has their own version of, and the ones the user deleted. */
  private toKeptNote(
    target: string,
    changedPaths: readonly string[],
    deletedPaths: readonly string[],
  ): IDiagnostic {
    const actions = [
      ...(changedPaths.length === 0
        ? []
        : [`kept your own version of ${this.describeFiles(changedPaths)}`]),
      ...(deletedPaths.length === 0
        ? []
        : [`did not bring back ${this.describeFiles(deletedPaths)}, which you deleted`]),
    ];
    return {
      code: 'Docs/ScaffoldKept',
      severity: DiagnosticSeverity.note,
      message: `The ${target} target ${actions.join(', and ')}.`,
      location: noLocation,
      target,
      fix:
        deletedPaths.length === 0
          ? null
          : `To get a deleted file back, delete its line from "scaffoldFiles" in ${ownedFileRecordName} and build again.`,
      detail:
        'Your files win: stainlex writes a scaffold file only once, and only while neither it nor an equivalent exists. See the docs-site guide if the site does not call stainlexDocs().',
    };
  }

  private describeFiles(paths: readonly string[]): string {
    const count = paths.length === 1 ? '1 scaffold file' : `${String(paths.length)} scaffold files`;
    return `${count}: ${paths.map((path) => `'${path}'`).join(', ')}`;
  }
}
