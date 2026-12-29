/** What a person can change in a past update (F50, SP-33). */
export interface IIncidentUpdateEdit {
  /** Its text. */
  message: string;
  /** Its time, in milliseconds since 1970. Its place among the other updates stays. */
  displayAt: number;
  /** Whether people are to be told of it. Readers do not see this, so the page does not say "edited" for it. */
  isTellingWanted: boolean;
}
