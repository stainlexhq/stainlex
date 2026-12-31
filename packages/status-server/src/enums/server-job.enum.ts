/** The work of the server that no setting of `status.yml` stands for (F50, design part 1 §1). */
export enum ServerJob {
  /** Starting and ending downtime, and reminding the team. */
  clock = 'clock',
  /** Reading the listed status pages. */
  linkedPages = 'linkedPages',
  /** Telling the team of listed status pages that give no state. */
  linkedPageTrouble = 'linkedPageTrouble',
  /** Telling the team of changes made without the admin that did not fit. */
  conflictTrouble = 'conflictTrouble',
  /** Deleting old rows. */
  retention = 'retention',
  /** Asking the people of an imported list whether they want status updates. */
  importQuestions = 'importQuestions',
}
