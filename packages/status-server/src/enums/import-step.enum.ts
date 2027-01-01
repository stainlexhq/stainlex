/** The steps in which an import writes, in their order (F50, design part 3 §13). */
export enum ImportStep {
  /** The name, the look and the links. */
  page = 'page',
  /** Groups and components. */
  components = 'components',
  /** The uptime of past days. */
  uptime = 'uptime',
  /** Planned downtime. */
  downtime = 'downtime',
  /** Incidents. Until they are here the page would be green for what an open one holds. */
  incidents = 'incidents',
  /** Templates. */
  templates = 'templates',
  /** Whoever gets status updates. */
  subscribers = 'subscribers',
}
