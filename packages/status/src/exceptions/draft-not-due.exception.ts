import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised inside the write of a draft when the page or the checks do not ask for it any more, such as after somebody reported
 * the same problem (F50, design part 2 §6.4). Nothing was written, and there is nothing to do about it.
 */
export class DraftNotDueException extends DomainException {
  readonly code = 'draftNotDue';

  readonly exitCode = 1;

  constructor() {
    super('Something changed in the meantime, so this draft is not needed as it was.');
  }
}
