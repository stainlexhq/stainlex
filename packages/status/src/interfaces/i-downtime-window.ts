/** When a downtime is planned, in milliseconds since 1970 (F50, SP-52). */
export interface IDowntimeWindow {
  /** The planned start. */
  scheduledFor: number;
  /** The planned end, which is after the start. */
  scheduledUntil: number;
}
