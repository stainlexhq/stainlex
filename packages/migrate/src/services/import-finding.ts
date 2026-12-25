import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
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
    location: { spec: null, config: null, surface: null },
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
