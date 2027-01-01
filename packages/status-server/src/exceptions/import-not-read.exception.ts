import { DomainException } from '@stainlex/diagnostics';

/** Raised when an account is to be imported of which not everything is read, or what was read is deleted by now (F50, task 1808). */
export class ImportNotReadException extends DomainException {
  readonly code = 'importNotRead';

  readonly exitCode = 1;

  constructor() {
    super('What was read of your Statuspage account is not here any more. Read it again.');
  }
}
