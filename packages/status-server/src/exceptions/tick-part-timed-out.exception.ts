import { DomainException } from '@stainlex/diagnostics';

/** Raised when a part of the tick does not come to its end in time (F50, design part 1 §1). */
export class TickPartTimedOutException extends DomainException {
  readonly code = 'tickPartTimedOut';

  readonly exitCode = 1;

  constructor() {
    super('It took too long, and the server no longer waits for it. The next run tries again.');
  }
}
