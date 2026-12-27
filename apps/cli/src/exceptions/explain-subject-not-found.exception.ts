import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the subject of `stainlex explain` is neither a diagnostic code nor a config key (M11 design v2 §5.2).
 *
 * @remarks
 * Exit `2`, invalid usage. The message names both kinds, each with its nearest name, because a missing slash or an
 * extra one makes the subject the wrong kind.
 */
export class ExplainSubjectNotFoundException extends DomainException {
  readonly code = 'explainSubjectNotFound';

  readonly exitCode = 2;

  /**
   * @param subject - the subject, as asked.
   * @param nearestCode - the diagnostic code it was probably meant to be, or `null` when none is close.
   * @param nearestKey - the config key it was probably meant to be, or `null` when none is close.
   */
  constructor(
    readonly subject: string,
    readonly nearestCode: string | null,
    readonly nearestKey: string | null,
  ) {
    super(
      `${subject} is neither a diagnostic code nor a config key. Nearest diagnostic code: ${nearestCode ?? 'none is close'}. Nearest config key: ${nearestKey ?? 'none is close'}.`,
    );
  }
}
