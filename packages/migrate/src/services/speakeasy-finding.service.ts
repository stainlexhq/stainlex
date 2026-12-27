import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IConfigLocation,
} from '@stainlex/diagnostics';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import type { ISpeakeasyFileSource } from '../interfaces/i-speakeasy-file-source.js';
import type { ISpeakeasyFinding } from '../interfaces/i-speakeasy-finding.js';
import type { ISpeakeasyNote } from '../interfaces/i-speakeasy-note.js';

/** The map every Speakeasy finding's `detail` cites. */
const mapReference = 'from-speakeasy-v1.md §2';

/**
 * Raises the `Import/*` findings of the Speakeasy importer (M19 design appendix §6.2), each located
 * at the key it is about and carrying the vendor reference in `detail`.
 *
 * @remarks
 * One method per code, so a mapping names what it found, not how a diagnostic is built. Every finding
 * has the source location (file and line) and the fix sentence of the family.
 */
export class SpeakeasyFindingService {
  /**
   * Warning `Import/NoEquivalent`: a Speakeasy setting with no stainlex meaning.
   *
   * @param file - the file the key is in.
   * @param segments - the key.
   * @param why - why it has no equivalent, ending without a full stop.
   * @param collector - receives the finding.
   */
  public noEquivalent(
    file: ISpeakeasyFileSource,
    segments: readonly string[],
    why: string,
    collector: DiagnosticCollector,
  ): void {
    this.report(
      {
        code: importDiagnosticCodes.noEquivalent,
        severity: DiagnosticSeverity.warning,
        file,
        segments,
        message: `${this.describe(file, segments)}: ${why}.`,
        fix: 'The generated SDK will differ here; compare with `stainlex diff`.',
        reason: `${mapReference} "Cannot map".`,
      },
      collector,
    );
  }

  /**
   * Note `Import/NotImported`: hosted-only, a vendor pin or content with no effect on the SDK.
   *
   * @param file - the file the key is in.
   * @param segments - the key.
   * @param note - why it is not imported, and where it belongs.
   * @param collector - receives the finding.
   */
  public notImported(
    file: ISpeakeasyFileSource,
    segments: readonly string[],
    note: ISpeakeasyNote,
    collector: DiagnosticCollector,
  ): void {
    this.report(
      {
        code: importDiagnosticCodes.notImported,
        severity: DiagnosticSeverity.note,
        file,
        segments,
        message: `${this.describe(file, segments)}: ${note.why}.`,
        fix: note.fix,
        reason: `${mapReference} "Cannot map".`,
      },
      collector,
    );
  }

  /**
   * Warning `Import/PartialMapping`: mapped with loss.
   *
   * @param file - the file the key is in, or `null` for a project-wide finding.
   * @param segments - the key.
   * @param message - one sentence naming what was kept and what was not.
   * @param collector - receives the finding.
   */
  public partialMapping(
    file: ISpeakeasyFileSource | null,
    segments: readonly string[],
    message: string,
    collector: DiagnosticCollector,
  ): void {
    this.report(
      {
        code: importDiagnosticCodes.partialMapping,
        severity: DiagnosticSeverity.warning,
        file,
        segments,
        message,
        fix: 'Check the mapped value in stainlex.yml and add what was not kept.',
        reason: `${mapReference} "Maps with a transform".`,
      },
      collector,
    );
  }

  /**
   * Raises a finding of any other `Import/*` code, such as an Error.
   *
   * @param finding - the finding.
   * @param collector - receives it.
   */
  public report(finding: ISpeakeasyFinding, collector: DiagnosticCollector): void {
    const { file, segments } = finding;
    const position = file?.parsed.positionOf(segments) ?? null;
    const config: IConfigLocation | null =
      file === null
        ? null
        : {
            file: file.filePath,
            line: position?.line ?? 1,
            column: position?.column ?? 1,
            keyPath: segments.join('.'),
          };
    collector.add({
      code: finding.code,
      severity: finding.severity,
      message: finding.message,
      location: { spec: null, config, surface: null },
      target: null,
      fix: finding.fix,
      detail: `Owner: F46. Reason: ${finding.reason}`,
    });
  }

  /** `<file name> <dotted key>`, or the file name alone for the whole file. */
  private describe(file: ISpeakeasyFileSource, segments: readonly string[]): string {
    const name = file.filePath.split('/').slice(-2).join('/');
    return segments.length === 0 ? name : `${name} \`${segments.join('.')}\``;
  }
}
