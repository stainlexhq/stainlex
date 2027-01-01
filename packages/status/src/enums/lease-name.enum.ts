/** The jobs of which only one may run at a time (F50, design part 1 §1): the ids of the `lease` table's rows. */
export enum LeaseName {
  /** Publishing the page. */
  publish = 'publish',
  /** Reading the monitor's status feed. */
  feed = 'feed',
  /** Reading the listed status pages. */
  linkedPages = 'linkedPages',
  /** Looking up the status pages that somebody pasted. */
  linkedPageLookUp = 'linkedPageLookUp',
  /** Telling the team of listed status pages that give no state. */
  linkedPageTrouble = 'linkedPageTrouble',
  /** Telling the team of changes made without the admin that did not fit. */
  conflictTrouble = 'conflictTrouble',
  /** Taking the steps the clock starts. */
  time = 'time',
  /** Sending email. */
  mail = 'mail',
  /** Copying the database to the private store. */
  backup = 'backup',
  /** Deleting old rows. */
  retention = 'retention',
  /** Reading or writing an import from Statuspage. */
  import = 'import',
  /** Asking the people of an imported list whether they want status updates. */
  importQuestions = 'importQuestions',
}
