import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised while a thing from Instatus is read that has a state or a kind nobody here knows (F50, task 1908). The import goes on: the
 * thing stays behind as a whole, and the report names it.
 */
export class InstatusWordUnknownException extends DomainException {
  readonly code = 'instatusWordUnknown';

  readonly exitCode = 1;

  /** @param field - which field has it. */
  constructor(field: string) {
    super(`Nobody here knows the word in the field ${field}.`);
  }
}
