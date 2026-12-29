import { DomainException } from '@stainlex/diagnostics';

import type { EmergencyAction } from '../enums/emergency-action.enum.js';

/**
 * Raised when a change that is to be written without the admin holds something its action does not take (F50, design part 1
 * §5.4, appendix 2 §H).
 *
 * @remarks
 * Exit `1`. Nothing was written. Everything in such a file is public, so a note, a list of people to tell or anything else
 * that is not in the table of appendix §F must never get into one.
 */
export class EmergencyFieldRefusedException extends DomainException {
  readonly code = 'Status/EmergencyFieldRefused';

  readonly exitCode = 1;

  /**
   * @param action - what was to be done.
   * @param fieldName - the field that has no place there. Its value is not told: it may be private.
   */
  constructor(
    readonly action: EmergencyAction,
    readonly fieldName: string,
  ) {
    super(
      `Nothing was written, because "${fieldName}" cannot be given to "${action}" without the admin: all that is written this way is public. Leave it out, and add it in the admin when that is back.`,
    );
  }
}
