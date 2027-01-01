/** Where a subscription stands (F50, appendix 2 §I): the values of the `state` column of `subscriber`. Leaving deletes the row. */
export enum SubscriberState {
  /** Asked for, and the person has not confirmed it yet. It goes after 7 days. */
  unconfirmed = 'unconfirmed',
  /** Confirmed by the person: they are told. */
  active = 'active',
  /** The address refused a message for good. Nothing is sent, and it goes after 90 days unless somebody puts it back. */
  quarantined = 'quarantined',
  /** Imported, and waiting for the release that has its channel. */
  held = 'held',
}
