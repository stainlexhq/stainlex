import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import type { IImportFindingText } from '../interfaces/i-import-finding-text.js';
import type { IImportFindingSite } from '../interfaces/i-import-finding-site.js';
import type { IImportFindingRequest } from '../interfaces/i-import-finding-request.js';

/** The feature that owns every `Import/*` code: the `owner` of their rows in the diagnostic catalogue. */
const importFindingOwner = 'F46';

/**
 * Reports an `Import/*` finding that has no source position, for a value an importer or rule sees
 * without its location.
 *
 * @param collector - receives the finding.
 * @param finding - the code, severity, message, fix and reason.
 */
export function reportImportFinding(
  collector: DiagnosticCollector,
  finding: IImportFindingRequest,
): void {
  collector.add({
    code: finding.code,
    severity: finding.severity,
    message: finding.message,
    location: {
      spec: null,
      config:
        finding.site === undefined
          ? null
          : { file: finding.site.file, line: finding.site.line ?? 1, column: 1, keyPath: '' },
      surface: null,
    },
    target: null,
    fix: finding.fix,
    detail: `Owner: ${importFindingOwner}. Reason: ${finding.reason}`,
  });
}

/**
 * Reports a Note: a source item that is docs content or a vendor setting with no effect on the SDK
 * (`Import/NotImported`).
 *
 * @param collector - receives the finding.
 * @param message - one sentence naming what was left out.
 * @param fix - where the item belongs.
 * @param reason - the vendor doc or rule behind the finding, for `detail`.
 * @param site - where in a source file the item is, when it has a position.
 */
export function reportNotImported(
  collector: DiagnosticCollector,
  message: string,
  fix: string,
  reason: string,
): void {
  reportImportFinding(collector, {
    code: importDiagnosticCodes.notImported,
    severity: DiagnosticSeverity.note,
    message,
    fix,
    reason,
  });
}

/**
 * Reports a Warning: a source item mapped with loss (`Import/PartialMapping`).
 *
 * @param collector - receives the finding.
 * @param message - one sentence naming what was kept and what was not.
 * @param fix - what to check or set by hand.
 * @param reason - the vendor doc or open ruling behind the finding, for `detail`.
 */
export function reportPartialMapping(
  collector: DiagnosticCollector,
  message: string,
  fix: string,
  reason: string,
): void {
  reportImportFinding(collector, {
    code: importDiagnosticCodes.partialMapping,
    severity: DiagnosticSeverity.warning,
    message,
    fix,
    reason,
  });
}

/**
 * Reports a Warning: a source setting with no stainlex meaning (`Import/NoEquivalent`).
 *
 * @param collector - receives the finding.
 * @param text - the message, the fix and the vendor doc behind it.
 * @param site - where in a source file the item is, when it has a position.
 */
export function reportNoEquivalent(
  collector: DiagnosticCollector,
  text: IImportFindingText,
  site?: IImportFindingSite,
): void {
  reportImportFinding(collector, {
    code: importDiagnosticCodes.noEquivalent,
    severity: DiagnosticSeverity.warning,
    ...text,
    site,
  });
}

/**
 * Reports an Error: a required value the source lacks (`Import/MissingValue`).
 *
 * @param collector - receives the finding.
 * @param text - the message, the fix and the vendor doc behind it.
 * @param site - where in a source file the item is, when it has a position.
 */
export function reportMissingValue(
  collector: DiagnosticCollector,
  text: IImportFindingText,
  site?: IImportFindingSite,
): void {
  reportImportFinding(collector, {
    code: importDiagnosticCodes.missingValue,
    severity: DiagnosticSeverity.error,
    ...text,
    site,
  });
}

/**
 * Reports an Error: the source holds more than one API or spec (`Import/MultipleApis`).
 *
 * @param collector - receives the finding.
 * @param text - the message, the fix and the vendor doc behind it.
 * @param site - where in a source file the item is, when it has a position.
 */
export function reportMultipleApis(
  collector: DiagnosticCollector,
  text: IImportFindingText,
  site?: IImportFindingSite,
): void {
  reportImportFinding(collector, {
    code: importDiagnosticCodes.multipleApis,
    severity: DiagnosticSeverity.error,
    ...text,
    site,
  });
}

/**
 * Reports an Error: the spec is hosted or in a registry (`Import/SpecNotLocal`).
 *
 * @param collector - receives the finding.
 * @param text - the message, the fix and the vendor doc behind it.
 * @param site - where in a source file the item is, when it has a position.
 */
export function reportSpecNotLocal(
  collector: DiagnosticCollector,
  text: IImportFindingText,
  site?: IImportFindingSite,
): void {
  reportImportFinding(collector, {
    code: importDiagnosticCodes.specNotLocal,
    severity: DiagnosticSeverity.error,
    ...text,
    site,
  });
}

/**
 * Reports a Fatal: the source's API is not OpenAPI (`Import/UnsupportedSourceFormat`).
 *
 * @param collector - receives the finding.
 * @param text - the message, the fix and the vendor doc behind it.
 * @param site - where in a source file the item is, when it has a position.
 */
export function reportUnsupportedSourceFormat(
  collector: DiagnosticCollector,
  text: IImportFindingText,
  site?: IImportFindingSite,
): void {
  reportImportFinding(collector, {
    code: importDiagnosticCodes.unsupportedSourceFormat,
    severity: DiagnosticSeverity.fatal,
    ...text,
    site,
  });
}

/**
 * Reports a Note at a position in a source file: an item with no effect on the SDK (`Import/NotImported`).
 *
 * @param collector - receives the finding.
 * @param text - the message, the fix and the vendor doc behind it.
 * @param site - where in a source file the item is, when it has a position.
 */
export function reportNotImportedAt(
  collector: DiagnosticCollector,
  text: IImportFindingText,
  site?: IImportFindingSite,
): void {
  reportImportFinding(collector, {
    code: importDiagnosticCodes.notImported,
    severity: DiagnosticSeverity.note,
    ...text,
    site,
  });
}

/**
 * Reports a Warning at a position in a source file: an item mapped with loss (`Import/PartialMapping`).
 *
 * @param collector - receives the finding.
 * @param text - the message, the fix and the vendor doc behind it.
 * @param site - where in a source file the item is, when it has a position.
 */
export function reportPartialMappingAt(
  collector: DiagnosticCollector,
  text: IImportFindingText,
  site?: IImportFindingSite,
): void {
  reportImportFinding(collector, {
    code: importDiagnosticCodes.partialMapping,
    severity: DiagnosticSeverity.warning,
    ...text,
    site,
  });
}
