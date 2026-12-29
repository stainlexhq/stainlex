import { DomainException } from '@stainlex/diagnostics';

import { ChangeRefusal } from '../enums/change-refusal.enum.js';

/** What a person is told for each reason. */
const reasonTexts: Record<ChangeRefusal, string> = {
  [ChangeRefusal.nameMissing]: 'the name is empty. Give it a name.',
  [ChangeRefusal.startDateUnreadable]:
    'the start date is not a day. Write it as year, month and day, such as 2027-01-31.',
  [ChangeRefusal.startDateAfterDowntime]:
    'there is downtime on record before the new start date. Choose a date before that downtime.',
  [ChangeRefusal.orderOutdated]:
    'the new order names something that is no longer in this list. Look at the list as it is now, then order it again.',
};

/**
 * Raised when a change to the page does not fit what is there (F50, design part 1 §4.3).
 *
 * @remarks
 * Exit `1`. Nothing was written.
 */
export class ChangeRefusedException extends DomainException {
  readonly code = 'Status/ChangeRefused';

  readonly exitCode = 1;

  /** @param refusal - the reason, so that a form can show it beside its field. */
  constructor(readonly refusal: ChangeRefusal) {
    super(`Nothing was saved, because ${reasonTexts[refusal]}`);
  }
}
