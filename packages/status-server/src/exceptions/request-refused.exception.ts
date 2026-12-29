import { DomainException } from '@stainlex/diagnostics';

import { type RefusalStatus, refusalWords } from '../constants/refusal-words.constant.js';

/**
 * Raised by a guard or a route that does not do what was asked (F50, design part 3 §15). The handler turns it into the
 * page, or for the API the JSON, of its status.
 */
export class RequestRefusedException extends DomainException {
  readonly code = 'requestRefused';

  readonly exitCode = 1;

  /**
   * @param status - the HTTP status, which picks the words.
   * @param headers - headers the status needs, such as `Retry-After`.
   */
  constructor(
    readonly status: RefusalStatus,
    readonly headers: ReadonlyMap<string, string> = new Map(),
  ) {
    super(refusalWords[status].text);
  }
}
