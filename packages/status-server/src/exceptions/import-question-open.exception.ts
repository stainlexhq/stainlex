import { DomainException } from '@stainlex/diagnostics';

import { importSourceWords } from '../constants/import-source-words.constant.js';
import type { ImportSource } from '../enums/import-source.enum.js';

/** Raised when an account is imported before anybody said what becomes of the people who may never have been asked (F50, D259). */
export class ImportQuestionOpenException extends DomainException {
  readonly code = 'importQuestionOpen';

  readonly exitCode = 1;

  /**
   * @param source - the service they come from.
   * @param count - how many people it is about.
   */
  constructor(source: ImportSource, count: number) {
    super(
      `${importSourceWords[source].questionOpen(count)} Choose first whether to keep them or to ask them. No subscriber was imported.`,
    );
  }
}
