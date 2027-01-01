/** Why an answer of another status page gives no state (F50, hub design H4.3): the reader turns each into a sentence of ours. */
export enum LinkedReadFailure {
  /** The answer is not JSON, such as an HTML page that answers 200, or is JSON that is not an object. */
  notJson = 'notJson',
  /** The answer has no `status.indicator` that is text. */
  indicatorMissing = 'indicatorMissing',
  /** The `status.indicator` is not one of `none`, `maintenance`, `minor`, `major` and `critical`. */
  indicatorUnknown = 'indicatorUnknown',
  /** A list the answer holds (`incidents`, `scheduled_maintenances`, `components`, `linked_pages`) is no list of objects, or is very long. */
  listUnreadable = 'listUnreadable',
  /** The page is a hub: it lists other pages and has no components of its own, so it gives no state to anybody (H4.4). */
  isHub = 'isHub',
  /** The page says it is well, but its `live.json` is over ten minutes old or unreadable: its admin may be dead. */
  liveFileOld = 'liveFileOld',
}
