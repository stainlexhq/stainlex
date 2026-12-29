/** Who runs stainlex on this machine, as Linux knows them (F50, task 1773). */
export interface IHostUser {
  /** The number of the user. */
  userId: number;
  /** The number of the user's own group. */
  groupId: number;
}
