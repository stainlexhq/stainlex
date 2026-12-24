import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import type { IImportFindingRequest } from '../interfaces/i-import-finding-request.js';
import type { IImportFindingRule } from '../interfaces/i-import-finding-rule.js';

/** The sentence each code ends with when the caller names none. */
const standardFixes = {
  noEquivalent: 'The generated SDK will differ here; compare with `stainlex diff`.',
  partialMapping:
    'Check the key in stainlex.yml, and set it by hand where the source meant otherwise.',
  notImported: 'Nothing to do: it has no effect on the SDK.',
  missingValue: 'Add the key to stainlex.yml.',
  multipleApis:
    'Pick one with `--api <name>`, run once per API in the directory that will hold its config.',
  specNotLocal: 'Export the spec into the repository and re-run with `--spec`.',
  unsupportedSourceFormat: 'Export the API to OpenAPI and re-run.',
} as const;

/**
 * Raises the `Import/*` findings of the importers (M19 design appendix �6.2), so every adapter
 * words and locates them the same way.
 *
 * @remarks
 * Each finding carries where the item is (a file and line, or the spec object), the fix, and a
 * `detail` naming the vendor document the mapping follows. An item that cannot map is raised here
 * and never written as a dead key into `stainlex.yml` (P1).
 */
export class ImportFindingService {
  /** Warning `Import/NoEquivalent`: a source setting with no stainlex meaning, so the output may differ. */
  public noEquivalent(request: IImportFindingRequest, collector: DiagnosticCollector): void {
    this.raise(
      {
        code: importDiagnosticCodes.noEquivalent,
        severity: DiagnosticSeverity.warning,
        standardFix: standardFixes.noEquivalent,
      },
      request,
      collector,
    );
  }

  /** Warning `Import/PartialMapping`: a source item mapped with loss. */
  public partialMapping(request: IImportFindingRequest, collector: DiagnosticCollector): void {
    this.raise(
      {
        code: importDiagnosticCodes.partialMapping,
        severity: DiagnosticSeverity.warning,
        standardFix: standardFixes.partialMapping,
      },
      request,
      collector,
    );
  }

  /** Note `Import/NotImported`: a hosted-only item, a vendor pin or docs content. */
  public notImported(request: IImportFindingRequest, collector: DiagnosticCollector): void {
    this.raise(
      {
        code: importDiagnosticCodes.notImported,
        severity: DiagnosticSeverity.note,
        standardFix: standardFixes.notImported,
      },
      request,
      collector,
    );
  }

  /** Error `Import/MissingValue`: a required value the source lacks and the spec cannot supply. */
  public missingValue(request: IImportFindingRequest, collector: DiagnosticCollector): void {
    this.raise(
      {
        code: importDiagnosticCodes.missingValue,
        severity: DiagnosticSeverity.error,
        standardFix: standardFixes.missingValue,
      },
      request,
      collector,
    );
  }

  /** Error `Import/MultipleApis`: the source holds more than one API or spec. */
  public multipleApis(request: IImportFindingRequest, collector: DiagnosticCollector): void {
    this.raise(
      {
        code: importDiagnosticCodes.multipleApis,
        severity: DiagnosticSeverity.error,
        standardFix: standardFixes.multipleApis,
      },
      request,
      collector,
    );
  }

  /** Error `Import/SpecNotLocal`: the spec is hosted or in a registry. */
  public specNotLocal(request: IImportFindingRequest, collector: DiagnosticCollector): void {
    this.raise(
      {
        code: importDiagnosticCodes.specNotLocal,
        severity: DiagnosticSeverity.error,
        standardFix: standardFixes.specNotLocal,
      },
      request,
      collector,
    );
  }

  /** Fatal `Import/UnsupportedSourceFormat`: the source's API is not OpenAPI. */
  public unsupportedSourceFormat(
    request: IImportFindingRequest,
    collector: DiagnosticCollector,
  ): void {
    this.raise(
      {
        code: importDiagnosticCodes.unsupportedSourceFormat,
        severity: DiagnosticSeverity.fatal,
        standardFix: standardFixes.unsupportedSourceFormat,
      },
      request,
      collector,
    );
  }

  /** Adds one finding, located at the file line when the request has one. */
  private raise(
    rule: IImportFindingRule,
    request: IImportFindingRequest,
    collector: DiagnosticCollector,
  ): void {
    const pointer = request.specPointer === '' ? '/' : request.specPointer;
    const pointerNote = pointer === null ? '' : ` (spec ${pointer})`;
    collector.add({
      code: rule.code,
      severity: rule.severity,
      message: `${request.message}${pointerNote}`,
      location: {
        spec: null,
        config:
          request.file === null
            ? null
            : { file: request.file, line: request.line ?? 1, column: 1, keyPath: '' },
        surface: null,
      },
      target: null,
      fix: request.fix ?? rule.standardFix,
      detail: `Owner: F46. Reason: ${request.source}.`,
    });
  }
}
