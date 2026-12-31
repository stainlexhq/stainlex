import { DomainException } from '@stainlex/diagnostics';

import type { IImportObstacle } from '../interfaces/i-import-report.js';

/** Raised when an account may not be imported, whatever was said to the preview (F50, design part 3 §13). */
export class ImportRefusedException extends DomainException {
  readonly code = 'importRefused';

  readonly exitCode = 1;

  /** @param obstacle - why. */
  constructor({ text, title }: IImportObstacle) {
    super(`${title} ${text}`);
  }
}
