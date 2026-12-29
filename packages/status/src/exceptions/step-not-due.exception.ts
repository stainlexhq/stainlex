import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised inside the write of a step of the clock when the downtime does not ask for that step any more, such as after an
 * extension (F50, design part 2 §8.2). Nothing was written, and there is nothing to do about it.
 */
export class StepNotDueException extends DomainException {
  readonly code = 'stepNotDue';

  readonly exitCode = 1;

  constructor() {
    super('The downtime was changed in the meantime, so this step is not due any more.');
  }
}
