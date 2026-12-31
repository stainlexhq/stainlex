import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the private store does not take the notes about who is asked to confirm after an import (F50, design part 3 §16.2).
 *
 * @remarks
 * Exit `1`. Nobody is asked without a note, or a restored backup would ask them a second time.
 */
export class QuestionRecordFailedException extends DomainException {
  readonly code = 'questionRecordFailed';

  readonly exitCode = 1;

  /** @param reason - why, without the hash of an address. */
  constructor(reason: string) {
    super(
      `The store of the backups did not take the notes about the imported people who are asked to confirm. They are asked once it does, and the server tries again every minute. ${reason}`,
    );
  }
}
