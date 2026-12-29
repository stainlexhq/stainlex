import { DomainException } from '@stainlex/diagnostics';

/** Raised when a guard or a route takes longer than a request may take: a fault inside, not the caller's. */
export class AnswerTimedOutException extends DomainException {
  readonly code = 'answerTimedOut';

  readonly exitCode = 1;

  constructor() {
    super('The admin took too long to answer a request.');
  }
}
