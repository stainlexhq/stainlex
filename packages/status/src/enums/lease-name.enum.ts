/** The jobs of which only one may run at a time (F50, design part 1 §1): the ids of the `lease` table's rows. */
export enum LeaseName {
  /** Publishing the page. */
  publish = 'publish',
  /** Reading the monitor's status feed. */
  feed = 'feed',
  /** Taking the steps the clock starts. */
  time = 'time',
  /** Sending email. */
  mail = 'mail',
  /** Copying the database to the private store. */
  backup = 'backup',
  /** Deleting old rows. */
  retention = 'retention',
}
