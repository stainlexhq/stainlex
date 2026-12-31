import { DomainException } from '@stainlex/diagnostics';
import { type ImportSource, importSourceNames } from '@stainlex/status-server';

import { importKeyVariables } from '../constants/import-key-variables.constant.js';

/**
 * Raised when there is no API key of the service, or one that cannot be sent (F50, design appendix §C).
 *
 * @remarks
 * Exit `2`. Nothing was sent. It never repeats the key.
 */
export class ImportKeyRefusedException extends DomainException {
  readonly code: string;

  readonly exitCode = 2;

  /**
   * @param source - the service.
   * @param isSet - whether the variable has a value, which then holds something no key has.
   */
  constructor(source: ImportSource, isSet: boolean) {
    super(
      `${importKeyVariables[source]} ${isSet ? 'does not hold an API key: it has a space, a line break or another character that no key has' : 'is not set'}. An owner of your ${importSourceNames[source]} account makes a key there. Give it to the command in that variable, and never as an argument.`,
    );
    this.code = `${source}KeyRefused`;
  }
}
