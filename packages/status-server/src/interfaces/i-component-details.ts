/** The details of a component as its form has them: texts as typed (F50, design appendix §D, screen 6). */
export interface IComponentDetails {
  /** Its name. */
  name: string;
  /** What it is; empty for nothing. */
  description: string;
  /** The id of its group; empty for none. */
  groupId: string;
  /** The first day that counts, as typed; empty for none. */
  startDate: string;
  /** Whether the page shows its uptime. */
  isUptimeShown: boolean;
}
