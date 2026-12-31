import { DomainException } from '@stainlex/diagnostics';

import { importSourceNames } from '../constants/import-source-names.constant.js';
import type { ImportSource } from '../enums/import-source.enum.js';

/** Raised when an account is to be imported of which not everything is read, or what was read is deleted by now (F50, task 1808). */
export class ImportNotReadException extends DomainException {
  readonly code = 'importNotRead';

  readonly exitCode = 1;

  /** @param source - the service that has the account; `null` when the import is forgotten altogether, and with it which one it was. */
  constructor(source: ImportSource | null) {
    const account = source === null ? 'account' : `${importSourceNames[source]} account`;
    super(`What was read of your ${account} is not here any more. Read it again.`);
  }
}
