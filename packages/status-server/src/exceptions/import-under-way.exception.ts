import { DomainException } from '@stainlex/diagnostics';

/** Raised when an import is started while another one runs on the same status page (F50, design part 3 §13). */
export class ImportUnderWayException extends DomainException {
  readonly code = 'importUnderWay';

  readonly exitCode = 1;

  constructor() {
    super(
      'Another import is running. Wait until it is done, or two minutes if it was just stopped.',
    );
  }
}
