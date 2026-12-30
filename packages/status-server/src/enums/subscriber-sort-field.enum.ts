/** By what a list of subscribers is sorted: the words of `sort_field` in Statuspage's API (F50, task 1795). */
export enum SubscriberSortField {
  /** The address, or whatever else tells them apart. */
  address = 'primary',
  /** When they asked. */
  createdAt = 'created_at',
  /** Since when their address refuses our messages. */
  quarantinedAt = 'quarantined_at',
}
