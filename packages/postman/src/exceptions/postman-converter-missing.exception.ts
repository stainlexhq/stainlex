import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `generate` needs the Postman converter and the stainlex cache does not hold a usable one (F49, design 2
 * §5.1, D163 PC-18): the directory has no marker for the pinned lock, or it has one and the installed package cannot
 * be loaded (a partial `node_modules`).
 *
 * @remarks
 * Exit `2`, invalid usage: the fix is one command, `stainlex postman setup`, and `generate` never fetches anything
 * itself.
 */
export class PostmanConverterMissingException extends DomainException {
  readonly code = 'Postman/ConverterMissing';

  readonly exitCode = 2;

  /**
   * @param converterDirectory - the directory looked in, absolute.
   * @param detail - why it is unusable, one sentence.
   */
  constructor(converterDirectory: string, detail: string) {
    super(
      `The Postman converter is not set up: ${detail} Run \`stainlex postman setup\` once to install it (${converterDirectory}).`,
      [converterDirectory],
    );
  }
}
