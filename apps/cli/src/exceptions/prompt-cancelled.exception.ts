import { DomainException } from '@stainlex/diagnostics';

/** Raised when a person ends a question with Ctrl-C or Ctrl-D, or the terminal closes. Exit `1`. */
export class PromptCancelledException extends DomainException {
  readonly code = 'promptCancelled';

  readonly exitCode = 1;

  constructor() {
    super('Stopped before the last question was answered. Nothing was written.');
  }
}
