import { DomainException } from '@stainlex/diagnostics';
import { ImportKeyFault, type ImportSource, importSourceNames } from '@stainlex/status-server';

import { importKeyVariables } from '../constants/import-key-variables.constant.js';

/** @returns what is wrong with what the variable of a service holds. */
function describeFault(source: ImportSource, fault: ImportKeyFault): string {
  switch (fault) {
    case ImportKeyFault.missing:
      return 'is not set';
    case ImportKeyFault.unusable:
      return 'does not hold an API key: it has a space, a line break or another character that no key has';
    case ImportKeyFault.ofInstatus:
      return `holds a key of Instatus, so it was not sent to ${importSourceNames[source]}`;
  }
}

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
   * @param fault - what is wrong with the key.
   */
  constructor(source: ImportSource, fault: ImportKeyFault) {
    super(
      `${importKeyVariables[source]} ${describeFault(source, fault)}. An owner of your ${importSourceNames[source]} account makes a key there. Give it to the command in that variable, and never as an argument.`,
    );
    this.code = `${source}KeyRefused`;
  }
}
