import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import type { IAnnotationFinding } from '../interfaces/i-annotation-finding.js';
import { importDiagnosticCodes } from './import-diagnostic-codes.constant.js';

/** The doc every Speakeasy extension finding cites. */
const extensionsReference =
  'from-speakeasy-v1.md §2 (https://www.speakeasy.com/docs/speakeasy-reference/extensions, retrieved 2026-12-24).';

/**
 * Raises `Import/NoEquivalent` for a Speakeasy extension, or a field of it, that stainlex has no
 * key for.
 *
 * @param collector - receives the finding.
 * @param extensionName - the extension, such as `x-speakeasy-errors`.
 * @param pointer - the JSON pointer of the object that carries it.
 * @param why - why it has no equivalent, ending without a full stop.
 * @remarks A rule sees only its value and the pointer, so the finding names the pointer in its message
 *   and has no spec location.
 */
export function reportNoEquivalentAnnotation(
  collector: DiagnosticCollector,
  extensionName: string,
  pointer: string,
  why: string,
): void {
  addAnnotationFinding(collector, {
    code: importDiagnosticCodes.noEquivalent,
    severity: DiagnosticSeverity.warning,
    extensionName,
    pointer,
    message: why,
    fix: 'The generated SDK will differ here; compare with `stainlex diff`.',
  });
}

/**
 * Raises `Import/PartialMapping` for a Speakeasy extension value mapped with loss, or not at all.
 *
 * @param collector - receives the finding.
 * @param extensionName - the extension.
 * @param pointer - the JSON pointer of the object that carries it.
 * @param what - what was kept and what was not, ending without a full stop.
 */
export function reportPartialAnnotation(
  collector: DiagnosticCollector,
  extensionName: string,
  pointer: string,
  what: string,
): void {
  addAnnotationFinding(collector, {
    code: importDiagnosticCodes.partialMapping,
    severity: DiagnosticSeverity.warning,
    extensionName,
    pointer,
    message: what,
    fix: 'Check the mapped value in stainlex.yml and add what was not kept.',
  });
}

/** Adds the finding with the family's location, message form and `detail`. */
function addAnnotationFinding(collector: DiagnosticCollector, finding: IAnnotationFinding): void {
  collector.add({
    code: finding.code,
    severity: finding.severity,
    message: `${finding.extensionName} at ${finding.pointer === '' ? '/' : finding.pointer}: ${finding.message}.`,
    location: { spec: null, config: null, surface: null },
    target: null,
    fix: finding.fix,
    detail: `Owner: F46. Reason: ${extensionsReference}`,
  });
}

/**
 * The endpoint of the operation a pointer names, as config binds it.
 *
 * @param pointer - an operation's JSON pointer, such as `/paths/~1pets/get`.
 * @returns `"<verb> <path>"`, such as `get /pets`; the pointer itself for anything else.
 */
export function toEndpoint(pointer: string): string {
  const [, root, path, verb] = pointer.split('/');
  if (root !== 'paths' || path === undefined || verb === undefined) {
    return pointer;
  }
  return `${verb} ${path.replaceAll('~1', '/').replaceAll('~0', '~')}`;
}
