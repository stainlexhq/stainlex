/** What a change is about (F50, appendix §A): the values of the `targetKind` column of `change`. */
export enum ChangeTargetKind {
  /** The page itself: its name, its settings, the order of its parts. */
  page = 'page',
  /** A group of components. */
  componentGroup = 'componentGroup',
  /** A component, its checks included. */
  component = 'component',
  /** An incident or a planned downtime, with its updates and its postmortem. */
  incident = 'incident',
  /** A person of the team. */
  member = 'member',
  /** An API key. */
  apiToken = 'apiToken',
  /** A change made without the admin that did not fit (F50, design part 1 §5.4), by the id of its file. */
  emergencyFile = 'emergencyFile',
  /** A line of the list of other status pages. */
  linkedPage = 'linkedPage',
  /** A ready text for incidents or downtime. */
  template = 'template',
  /** Somebody who gets status updates, by their id alone: the change log never has an address. */
  subscriber = 'subscriber',
}
