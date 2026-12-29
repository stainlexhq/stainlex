/** What a change that is written without the admin does (F50, design part 1 §5.4, appendix §F): the `action` of its file. */
export enum EmergencyAction {
  /** Puts a new incident on the page. */
  openIncident = 'openIncident',
  /** Adds an update to an incident, which may change its state and what it says of components. */
  addUpdate = 'addUpdate',
  /** Resolves an incident. */
  resolve = 'resolve',
  /** Plans a downtime. One whose planned start has passed is running already. */
  addDowntime = 'addDowntime',
  /** Starts a planned downtime. */
  startDowntime = 'startDowntime',
  /** Finishes a downtime that is running. */
  finishDowntime = 'finishDowntime',
  /** Calls a downtime off. */
  cancelDowntime = 'cancelDowntime',
  /** Moves the window of a downtime, or tells more about it. */
  changeDowntime = 'changeDowntime',
  /** Sets the status of a component by hand. */
  setComponent = 'setComponent',
}
