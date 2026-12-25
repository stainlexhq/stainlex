import { severityRank } from '../constants/diagnostic-catalogue.constant.js';
import { DiagnosticSeverity } from '../enums/diagnostic-severity.enum.js';
import { UnknownDiagnosticCodeException } from '../exceptions/unknown-diagnostic-code.exception.js';
import type { IConfigLocation } from '../interfaces/i-config-location.js';
import type { IDiagnostic } from '../interfaces/i-diagnostic.js';
import type { IDiagnosticDefinition } from '../interfaces/i-diagnostic-definition.js';
import type { ISpecLocation } from '../interfaces/i-spec-location.js';
import { stripUrlCredentials } from './strip-url-credentials.function.js';

/**
 * Gathers the diagnostics one run produces, refuses any that the catalogue does not describe, and
 * hands them back in a deterministic order.
 *
 * @remarks
 * One instance holds one run's findings, so each run creates its own. Stages add every finding
 * and carry on; only a fatal one stops the run, and the stage that adds it throws
 * `PipelineStoppedException` itself.
 */
export class DiagnosticCollector {
  private readonly definitionsByCode: ReadonlyMap<string, IDiagnosticDefinition>;

  private readonly diagnostics: IDiagnostic[] = [];

  /**
   * @param catalogue - every code that may be raised, with its allowed severities.
   */
  constructor(catalogue: readonly IDiagnosticDefinition[]) {
    this.definitionsByCode = new Map(catalogue.map((definition) => [definition.code, definition]));
  }

  /**
   * Records a diagnostic, without the credentials of any URL it quotes.
   *
   * @param diagnostic - the finding to record.
   * @throws UnknownDiagnosticCodeException when the code is not catalogued, or the severity is
   *   not one its catalogue entry allows. Nothing is recorded in that case.
   */
  add(diagnostic: IDiagnostic): void {
    const definition = this.definitionsByCode.get(diagnostic.code);
    if (definition === undefined) {
      throw new UnknownDiagnosticCodeException(diagnostic.code, diagnostic.severity, null);
    }
    if (!definition.allowedSeverities.includes(diagnostic.severity)) {
      throw new UnknownDiagnosticCodeException(
        diagnostic.code,
        diagnostic.severity,
        definition.allowedSeverities,
      );
    }
    this.diagnostics.push(this.withoutUrlCredentials(diagnostic));
  }

  /**
   * Lists the recorded diagnostics in output order.
   *
   * @returns a new array, ordered by severity (most severe first), then file, line, column and
   *   code. A diagnostic with no location sorts before the located ones of its severity.
   * @remarks
   * The order depends only on the diagnostics, never on the order stages added them, so two runs
   * over the same inputs print the same list (P3). Diagnostics that tie on every key keep the
   * order they were added in, because `Array.prototype.sort` is stable.
   */
  list(): readonly IDiagnostic[] {
    return [...this.diagnostics].sort((left, right) => this.compareDiagnostics(left, right));
  }

  /**
   * Tells whether any recorded diagnostic is fatal, which is the signal to stop the run.
   *
   * @returns `true` when at least one fatal diagnostic has been recorded.
   */
  hasFatal(): boolean {
    return this.diagnostics.some((diagnostic) => diagnostic.severity === DiagnosticSeverity.fatal);
  }

  /**
   * Removes URL credentials from a finding's texts and from the spec file it is in, which is a URL for a remote
   * document. A finding that quotes none is recorded as it is.
   */
  private withoutUrlCredentials(diagnostic: IDiagnostic): IDiagnostic {
    const { message, detail, fix, location } = diagnostic;
    const texts = [message, detail, fix, location.spec?.file];
    if (texts.every((text) => typeof text !== 'string' || stripUrlCredentials(text) === text)) {
      return diagnostic;
    }
    return {
      ...diagnostic,
      message: stripUrlCredentials(message),
      fix: fix === null ? null : stripUrlCredentials(fix),
      ...(detail === undefined ? {} : { detail: stripUrlCredentials(detail) }),
      location:
        location.spec === null
          ? location
          : {
              ...location,
              spec: { ...location.spec, file: stripUrlCredentials(location.spec.file) },
            },
    };
  }

  private compareDiagnostics(left: IDiagnostic, right: IDiagnostic): number {
    const differences = [
      severityRank.indexOf(left.severity) - severityRank.indexOf(right.severity),
      this.compareLocations(this.resolveSortLocation(left), this.resolveSortLocation(right)),
      this.compareText(left.code, right.code),
    ];
    return differences.find((difference) => difference !== 0) ?? 0;
  }

  /**
   * Orders locations by file, then line, then column. A missing location sorts first.
   */
  private compareLocations(
    left: ISpecLocation | IConfigLocation | null,
    right: ISpecLocation | IConfigLocation | null,
  ): number {
    if (left === null) {
      return right === null ? 0 : -1;
    }
    if (right === null) {
      return 1;
    }
    const differences = [
      this.compareText(left.file, right.file),
      left.line - right.line,
      left.column - right.column,
    ];
    return differences.find((difference) => difference !== 0) ?? 0;
  }

  /**
   * Picks the location a diagnostic is sorted by: the spec position when there is one, else the
   * config position.
   */
  private resolveSortLocation(diagnostic: IDiagnostic): ISpecLocation | IConfigLocation | null {
    return diagnostic.location.spec ?? diagnostic.location.config;
  }

  /**
   * Orders two strings by UTF-16 code unit, which is the same on every machine. `localeCompare`
   * would let the host's locale reorder the output.
   */
  private compareText(left: string, right: string): number {
    if (left < right) {
      return -1;
    }
    return left > right ? 1 : 0;
  }
}
