import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the published page was written by a newer stainlex, whose model this one cannot read without losing something
 * (F50, design part 1 §5.4, appendix 2 §H).
 *
 * @remarks
 * Exit `1`. Whoever writes without the admin catches it and prints the command of the version that `publish.json` names.
 */
export class ModelTooNewException extends DomainException {
  readonly code = 'Status/ModelTooNew';

  readonly exitCode = 1;

  /**
   * @param foundVersion - the version of the shape that was found.
   * @param knownVersion - the newest one this release reads.
   */
  constructor(
    readonly foundVersion: number,
    readonly knownVersion: number,
  ) {
    super(
      `The page was written by a newer stainlex (its model is ${String(foundVersion)}, and this version knows up to ${String(knownVersion)}). Use that version or a newer one.`,
    );
  }
}
