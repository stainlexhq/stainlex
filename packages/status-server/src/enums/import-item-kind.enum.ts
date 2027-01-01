/** What a row of the import's staging table is (F50, design part 3 §13): its `kind`. */
export enum ImportItemKind {
  /** The import itself, by the id of the Statuspage page. It is `read` once everything is. */
  import = 'import',
  /** How far one list has been read, by the kind of its rows. */
  list = 'list',
  /** The page's settings. */
  page = 'page',
  /** A component. Statuspage lists each group among them too, with `group: true`. */
  component = 'component',
  /** A group, with the ids of its components. */
  componentGroup = 'componentGroup',
  /** A component or a group that the public page does not show. Only its name is kept, for the team. */
  hiddenComponent = 'hiddenComponent',
  /** An incident or a planned maintenance, with all its updates. */
  incident = 'incident',
  /** An incident or a maintenance that is private at the service by now and is on the page here. Only its name here is kept. */
  hiddenEvent = 'hiddenEvent',
  /** A maintenance that is not over, read by itself: the list leaves out what it does at its start and end. */
  openMaintenance = 'openMaintenance',
  /** The list of planned maintenances of a service that has one. Its rows are `incident`. */
  maintenance = 'maintenance',
  /** A maintenance that the public page did not show. Only its name is kept, for the team. */
  unprovenMaintenance = 'unprovenMaintenance',
  /** When a component did not work, of a service that lists that (task 1908). What the public page does not show is not among them. */
  outage = 'outage',
  /** Whether the public page shows a postmortem or a maintenance, of a service that does not say it. It never has the text. */
  publicProof = 'publicProof',
  /** A template for incidents. */
  template = 'template',
  /** Something whose id cannot be one here, by the kind it would have been and that id. It stays behind, and is only named. */
  unusableId = 'unusableId',
  /** What a metric is; its points cannot be read. */
  metric = 'metric',
  /** An announcement that stays until somebody takes it away. Only its name is kept. */
  notice = 'notice',
  /** Somebody who is subscribed. */
  activeSubscriber = 'activeSubscriber',
  /** Somebody who is subscribed, by a second reading of the same list: for a service that does not say who has left. */
  recountedSubscriber = 'recountedSubscriber',
  /** Somebody whose address does not work. */
  quarantinedSubscriber = 'quarantinedSubscriber',
  /** Somebody who has left. */
  unsubscribed = 'unsubscribed',
  /** How many subscribers there are, by channel and state: all that is read of those who never confirmed. */
  subscriberCounts = 'subscriberCounts',
  /** The downtime of a component over some days. */
  uptime = 'uptime',
  /** The downtime of a component that somebody has changed on the day of the reading, on that day until then. */
  dayUnderWay = 'dayUnderWay',
  /** What a person answered to the one question of the preview. */
  choice = 'choice',
  /** Another page of the account. */
  otherPage = 'otherPage',
  /** That the import is being written, by the id of the page: `waiting` until the page may be published again. */
  writing = 'writing',
  /** What the import did: the one row that is left once it is done. */
  result = 'result',
}
