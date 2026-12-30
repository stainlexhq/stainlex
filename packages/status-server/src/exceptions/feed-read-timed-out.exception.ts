import { DomainException } from '@stainlex/diagnostics';

/** Raised when the store of the monitor's history does not answer in time (F50, design part 2 §6.2). */
export class FeedReadTimedOutException extends DomainException {
  readonly code = 'feedReadTimedOut';

  readonly exitCode = 1;

  constructor() {
    super('The store did not answer in time.');
  }
}
