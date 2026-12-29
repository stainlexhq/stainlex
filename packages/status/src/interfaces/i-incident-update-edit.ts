/** What a person can change in a past update (F50, SP-33). */
export interface IIncidentUpdateEdit {
  /** Its text. */
  message: string;
  /** Its time, in milliseconds since 1970. Its place among the other updates stays. */
  displayAt: number;
}
