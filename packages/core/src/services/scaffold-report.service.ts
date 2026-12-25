import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IDiagnostic,
  type IDiagnosticLocation,
} from '@stainlex/diagnostics';
import { toLfText } from '@stainlex/writer-kit';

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
   * Raises a `Docs/ScaffoldKept` Warning per half-written file, one Note naming the user's own versions,
   * then what the target finds in them (`IScaffoldRule.inspectKept`).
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
    const changedPaths = keptScaffolds
      .filter(({ file, text }) => text === null || toLfText(text) !== file.content)
      .map(({ file }) => file.path)
      .filter((path) => !halfWrittenScaffoldPaths.includes(path));
    if (changedPaths.length > 0) {
      collector.add(this.toKeptNote(target, changedPaths));
    }
    for (const { file, text } of keptScaffolds) {
      const findings = text === null ? [] : (file.scaffold?.inspectKept?.(text) ?? []);
      findings.forEach((finding) => {
        collector.add({ ...finding, location: noLocation, target });
      });
    }
  }

  /** Describes the files the user has their own version of. */
  private toKeptNote(target: string, paths: readonly string[]): IDiagnostic {
    const count = paths.length === 1 ? '1 scaffold file' : `${String(paths.length)} scaffold files`;
    return {
      code: 'Docs/ScaffoldKept',
      severity: DiagnosticSeverity.note,
      message: `The ${target} target kept your own version of ${count}: ${paths.map((path) => `'${path}'`).join(', ')}.`,
      location: noLocation,
      target,
      fix: null,
      detail:
        'Your files win: stainlex writes a scaffold file only while neither it nor an equivalent exists. See the docs-site guide if the site does not call stainlexDocs().',
    };
  }
}
