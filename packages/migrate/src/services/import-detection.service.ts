import { relative } from 'node:path';

import { toPosixPath } from '@stainlex/config';
import {
  DiagnosticSeverity,
  PipelineStoppedException,
  type DiagnosticCollector,
  type IDiagnostic,
} from '@stainlex/diagnostics';

import { ImportSource } from '../enums/import-source.enum.js';
import { ImportSourceNotFoundException } from '../exceptions/import-source-not-found.exception.js';
import type { IImportDetectionRequest } from '../interfaces/i-import-detection-request.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';
import type { IConfigImporter } from '../ports/config-importer.port.js';

/**
 * Finds the one import source `init` and `migrate` import from (M19 design §3.1, §4.2 step 1): runs
 * every registered importer's `detect`, applies `--from`, and refuses to pick between several.
 *
 * @remarks
 * - Several sources found is Fatal `Import/AmbiguousSource` (P6: never pick silently).
 * - With `stainlex.yml` present, only a Stainless source counts (design §4.5): foreign files are
 *   kept on purpose, and a Stainless file left beside it is a half-finished import to resume.
 *   `--from` still picks a foreign source, for `migrate --from`'s preview.
 * - Detection is synchronous and reads only markers, so it runs on every `init`.
 */
export class ImportDetectionService {
  /**
   * @param importers - the registered importers, in registration order, which is the order sources
   *   are listed in.
   */
  constructor(private readonly importers: readonly IConfigImporter[]) {}

  /**
   * Detects the import source.
   *
   * @param request - where to look, `--from`, and whether stainlex's config is already there.
   * @param collector - where the ambiguity Fatal is recorded.
   * @returns the source found, or `null` when there is none (the caller runs the spec bootstrap).
   * @throws ImportSourceNotFoundException when `--from` names a source that is not there (exit 2).
   * @throws PipelineStoppedException with `Import/AmbiguousSource` when several sources are found.
   */
  detect(
    request: IImportDetectionRequest,
    collector: DiagnosticCollector,
  ): IImportSourceMatch | null {
    if (request.from !== null) {
      return this.detectNamed(request, request.from);
    }
    const matches = this.importers
      .map((importer) => importer.detect(request))
      .filter((match): match is IImportSourceMatch => match !== null)
      .filter(
        (match) => !request.isStainlexConfigPresent || match.source === ImportSource.stainless,
      );
    if (matches.length > 1) {
      this.stopOnAmbiguousSource(request.startDirectory, matches, collector);
    }
    return matches[0] ?? null;
  }

  /**
   * Runs only the importer of the source `--from` named.
   *
   * @param request - where to look.
   * @param source - the source named.
   * @returns what that importer found.
   * @throws ImportSourceNotFoundException when no importer of that source finds its markers.
   */
  private detectNamed(request: IImportDetectionRequest, source: ImportSource): IImportSourceMatch {
    const importer = this.importers.find((candidate) => candidate.source === source);
    const match = importer?.detect(request) ?? null;
    if (match === null) {
      throw new ImportSourceNotFoundException(source, toPosixPath(request.startDirectory));
    }
    return match;
  }

  /**
   * Records and throws `Import/AmbiguousSource`, listing each source with its markers.
   *
   * @param startDirectory - where detection ran; markers are listed relative to it.
   * @param matches - every source found, in registration order.
   * @param collector - the run's collector.
   * @throws PipelineStoppedException always.
   */
  private stopOnAmbiguousSource(
    startDirectory: string,
    matches: readonly IImportSourceMatch[],
    collector: DiagnosticCollector,
  ): never {
    const listed = matches.map(
      (match) =>
        `--from ${match.source} (found ${match.markerPaths.map((path) => toPosixPath(relative(startDirectory, path))).join(', ')})`,
    );
    const diagnostic: IDiagnostic = {
      code: 'Import/AmbiguousSource',
      severity: DiagnosticSeverity.fatal,
      message: `This directory holds more than one project to import, and stainlex will not pick one silently. Run it again with one of: ${listed.join('; ')}.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: `Pass --from <source>, one of: ${matches.map((match) => match.source).join(', ')}.`,
    };
    collector.add(diagnostic);
    throw new PipelineStoppedException(diagnostic);
  }
}
