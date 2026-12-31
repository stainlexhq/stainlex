import { DomainException } from '@stainlex/diagnostics';

/** Raised when an account is imported before anybody said what becomes of the people who may never have been asked (F50, D259). */
export class ImportQuestionOpenException extends DomainException {
  readonly code = 'importQuestionOpen';

  readonly exitCode = 1;

  /** @param count - how many people it is about. */
  constructor(count: number) {
    super(
      `${String(count)} of the subscribers were added before 29 February 2024, perhaps without being asked. Choose first whether to keep them or to ask them. No subscriber was imported.`,
    );
  }
}
