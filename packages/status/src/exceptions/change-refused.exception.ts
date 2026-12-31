import { DomainException } from '@stainlex/diagnostics';

import { linkedPageLimits } from '../constants/linked-page-limits.constant.js';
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
  [ChangeRefusal.nameTooLong]: 'the name is longer than 255 characters. Shorten it.',
  [ChangeRefusal.timeZoneUnknown]: 'the time zone is not known. Write it like Europe/London.',
  [ChangeRefusal.pageExists]:
    'this database has a status page already. Change that one instead of making another.',
  [ChangeRefusal.messageMissing]: 'the update has no text. Write what readers should know.',
  [ChangeRefusal.messageTooLong]:
    'the text of the update is longer than 25,000 characters. Shorten it.',
  [ChangeRefusal.idUnreadable]: 'the id is not 12 lower-case letters and digits.',
  [ChangeRefusal.idTaken]: 'the id already belongs to another incident or update.',
  [ChangeRefusal.moveNotAllowed]: 'the incident cannot go from its present state to the new one.',
  [ChangeRefusal.claimAfterResolving]:
    'a resolved incident says nothing about its components any more. If one is still not well, keep the incident open, or set the status of the component by hand.',
  [ChangeRefusal.pastTimesMissing]:
    'a past incident needs the time it started and the time it ended.',
  [ChangeRefusal.momentOutOfRange]: 'a time is not in the years 2000 to 2100. Choose another one.',
  [ChangeRefusal.timeInFuture]: 'the time is still to come. Choose one that has passed.',
  [ChangeRefusal.timeOutOfOrder]:
    'the time does not fit the other times of the incident. An incident starts before its first update, and a changed update keeps its place among the others.',
  [ChangeRefusal.clockBehind]:
    'the clock of this machine is more than a day behind the page. Set it right, then try again.',
  [ChangeRefusal.clockAhead]:
    'the clock of this machine is more than a day ahead of the store. Set it right, then try again.',
  [ChangeRefusal.windowBackwards]:
    'the downtime ends before it starts, or at the same moment. Choose a later end.',
  [ChangeRefusal.downtimeBegun]:
    'the downtime has begun. Its start, its components and what happens at its start cannot change any more; its title and its end can.',
  [ChangeRefusal.checkStatusInvalid]:
    'a check that fails can only mean degraded performance, a partial outage or a major outage.',
  [ChangeRefusal.componentNotInDowntime]:
    'the downtime is not about one of the components. Add the component to the downtime first.',
  [ChangeRefusal.updateMissing]: 'the incident has no such update. Look at it as it is now.',
  [ChangeRefusal.customCssUnusable]:
    'your own CSS is longer than 100 KB, has a tag of HTML in it, or loads a file from another host.',
  [ChangeRefusal.customHtmlUnusable]:
    'your own header or footer is longer than 20 KB, or has something in it that cannot be there, such as a script, a form or a tag that is never closed.',
  [ChangeRefusal.linkedAddressUnusable]:
    'the address is not one that can be read. Write it as https:// and the host, such as https://status.example.com; a path after it is dropped.',
  [ChangeRefusal.linkedAddressTaken]: 'the list has a line for this address already.',
  [ChangeRefusal.linkedPagesTooMany]: `the list would have more than ${String(linkedPageLimits.maximumLines)} lines. Remove one before you add another.`,
  [ChangeRefusal.templateStateUnusable]:
    'the state is not one this kind of template can have. An incident template starts investigating, identified or monitoring; a downtime template starts scheduled.',
  [ChangeRefusal.postmortemTooEarly]:
    'only a resolved incident takes a postmortem. Resolve the incident first.',
  [ChangeRefusal.postmortemMissing]: 'this incident has no postmortem.',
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

  /**
   * @param refusal - the reason, so that a form can show it beside its field.
   * @param reasonText - the reason in words, when more can be said than the usual sentence.
   */
  constructor(
    readonly refusal: ChangeRefusal,
    readonly reasonText = reasonTexts[refusal],
  ) {
    super(`Nothing was saved, because ${reasonText}`);
  }
}
