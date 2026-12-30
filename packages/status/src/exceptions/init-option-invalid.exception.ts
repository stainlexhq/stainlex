import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when an option of `status init` cannot be used, before anything is asked, tried or written (F50, design part 1
 * §0.1).
 *
 * @remarks
 * Exit `2`. The value is not repeated, because people paste keys into addresses.
 */
export class InitOptionInvalidException extends DomainException {
  readonly code = 'invalidStatusInitOption';

  readonly exitCode = 2;

  /**
   * @param option - the option, such as `--page`.
   * @param remedy - what to write, as a whole sentence.
   */
  constructor(option: string, remedy: string) {
    super(`${option} cannot be used. ${remedy}`);
  }
}
