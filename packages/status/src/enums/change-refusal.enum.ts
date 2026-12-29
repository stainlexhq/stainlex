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
}
