import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the published page was written by a newer stainlex, whose model this one cannot read without losing something
 * (F50, design part 1 §5.4, appendix 2 §H).
 *
 * @remarks
 * Exit `1`. Without the admin it carries the line to run with the version that `publish.json` names.
 */
export class ModelTooNewException extends DomainException {
  readonly code = 'Status/ModelTooNew';

  readonly exitCode = 1;

  /**
   * @param foundVersion - the version of the shape that was found.
   * @param knownVersion - the newest one this release reads.
   * @param generator - the version of stainlex that wrote the page; `null` when it does not say.
   * @param commandLine - the line that does the same with that version; `null` when none is known.
   */
  constructor(
    readonly foundVersion: number,
    readonly knownVersion: number,
    readonly generator: string | null = null,
    readonly commandLine: string | null = null,
  ) {
    super(
      `The page was written by a newer stainlex (its model is ${String(foundVersion)}, and this version knows up to ${String(knownVersion)}). Use that version or a newer one.${commandLine === null ? '' : ` Run: ${commandLine}`}`,
    );
  }
}
