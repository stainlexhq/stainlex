/** Why a change is refused although the thing it is about exists (F50, design part 1 §4.3). */
export enum ChangeRefusal {
  /** The name is empty. */
  nameMissing = 'nameMissing',
  /** The start date is not a day written as `YYYY-MM-DD`. */
  startDateUnreadable = 'startDateUnreadable',
  /** The start date would hide an outage that is on record. */
  startDateAfterDowntime = 'startDateAfterDowntime',
  /** The new order names something that is not in the list any more. */
  orderOutdated = 'orderOutdated',
  /** The name is longer than Statuspage's limit. */
  nameTooLong = 'nameTooLong',
  /** The time zone is not one this server knows. */
  timeZoneUnknown = 'timeZoneUnknown',
  /** There is a page already, and a database holds one. */
  pageExists = 'pageExists',
  /** An update readers will see has no text. */
  messageMissing = 'messageMissing',
  /** An update is longer than Statuspage's limit. */
  messageTooLong = 'messageTooLong',
  /** The id a new incident or update brings is not 12 lower-case letters and digits. */
  idUnreadable = 'idUnreadable',
  /** The id a new incident or update brings belongs to another one. */
  idTaken = 'idTaken',
  /** The move is not in the table of appendix 2 §I. */
  moveNotAllowed = 'moveNotAllowed',
  /** An update that resolves an incident says that a component is still not well. */
  claimAfterResolving = 'claimAfterResolving',
  /** A past incident does not say when it started and when it ended. */
  pastTimesMissing = 'pastTimesMissing',
  /** A time is not in the years 2000 to 2100. */
  momentOutOfRange = 'momentOutOfRange',
  /** The time is still to come. */
  timeInFuture = 'timeInFuture',
  /** The time is before the incident started, or another update would change its place. */
  timeOutOfOrder = 'timeOutOfOrder',
  /** The clock of this machine is so far behind that a change made on it could not count. */
  clockBehind = 'clockBehind',
  /** The clock of this machine is so far ahead that a change made on it could not count. */
  clockAhead = 'clockAhead',
  /** A downtime does not end after it starts. */
  windowBackwards = 'windowBackwards',
  /** A downtime has begun, so its start, its components and what happens at the start are settled. */
  downtimeBegun = 'downtimeBegun',
  /** The status a check's failure is to mean is not one of trouble. */
  checkStatusInvalid = 'checkStatusInvalid',
  /** What is said of a downtime names a component that it is not about. */
  componentNotInDowntime = 'componentNotInDowntime',
  /** The incident has no such update. */
  updateMissing = 'updateMissing',
  /** The page's own CSS cannot be on the page. */
  customCssUnusable = 'customCssUnusable',
  /** The page's own header or footer cannot be on the page. */
  customHtmlUnusable = 'customHtmlUnusable',
  /** The address of a linked page is not `https://` and a host, with nothing but a path after it. */
  linkedAddressUnusable = 'linkedAddressUnusable',
  /** The page has a line for this address already. */
  linkedAddressTaken = 'linkedAddressTaken',
  /** The list would have more lines than a page may hold. */
  linkedPagesTooMany = 'linkedPagesTooMany',
  /** The state of a template is not one its kind can have. */
  templateStateUnusable = 'templateStateUnusable',
  /** An incident that is not resolved takes no postmortem. */
  postmortemTooEarly = 'postmortemTooEarly',
  /** There is no postmortem to take back. */
  postmortemMissing = 'postmortemMissing',
}
