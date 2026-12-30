import { DomainException, type IDiagnostic } from '@stainlex/diagnostics';

/**
 * Raised when `status serve` does not start because nothing could be published to the public store safely (F50, design
 * part 1 §5.1).
 *
 * @remarks
 * Exit `1`. It carries the code of the check that failed.
 */
export class StatusStoreRefusedException extends DomainException {
  readonly code: string;

  readonly exitCode = 1;

  /** @param diagnostic - what is wrong with the store. */
  constructor({ code, message }: IDiagnostic) {
    super(message);
    this.code = code;
  }
}
