import { DomainException } from '@stainlex/diagnostics';

import { statusAdminKeyVariable } from '../constants/status-admin-client.constant.js';

/**
 * Raised when there is no API key to call the admin with, or one that cannot be sent (F50, design appendix §C).
 *
 * @remarks
 * Exit `2`. Nothing was sent. It never repeats the key.
 */
export class StatusAdminKeyRefusedException extends DomainException {
  readonly code = 'statusAdminKeyRefused';

  readonly exitCode = 2;

  /** @param isSet - whether the variable has a value, which then holds something no key has. */
  constructor(isSet: boolean) {
    super(
      `${statusAdminKeyVariable} ${isSet ? 'does not hold an API key: it has a space, a line break or another character that no key has' : 'is not set'}. An owner makes a key in the admin, under People. Give it to the command in that variable, and never as an argument. While the admin is down no key helps: add --without-admin, which needs the key of the page's store instead.`,
    );
  }
}
