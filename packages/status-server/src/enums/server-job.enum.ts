/** The work of the server that no setting of `status.yml` stands for (F50, design part 1 §1). */
export enum ServerJob {
  /** Starting and ending downtime, and reminding the team. */
  clock = 'clock',
  /** Deleting old rows. */
  retention = 'retention',
}
