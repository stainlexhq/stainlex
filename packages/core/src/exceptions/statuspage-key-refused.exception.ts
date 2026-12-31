import { DomainException } from '@stainlex/diagnostics';

import { statuspageKeyVariable } from '../constants/statuspage-key-variable.constant.js';

/**
 * Raised when there is no API key of Statuspage, or one that cannot be sent (F50, design appendix §C).
 *
 * @remarks
 * Exit `2`. Nothing was sent. It never repeats the key.
 */
export class StatuspageKeyRefusedException extends DomainException {
  readonly code = 'statuspageKeyRefused';

  readonly exitCode = 2;

  /** @param isSet - whether the variable has a value, which then holds something no key has. */
  constructor(isSet: boolean) {
    super(
      `${statuspageKeyVariable} ${isSet ? 'does not hold an API key: it has a space, a line break or another character that no key has' : 'is not set'}. An owner of your Statuspage account makes a key there. Give it to the command in that variable, and never as an argument.`,
    );
  }
}
