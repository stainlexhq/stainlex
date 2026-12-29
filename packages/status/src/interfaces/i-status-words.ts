/** What a status of a part is called (F50 look §7). */
export interface IStatusWords {
  /** By itself, such as `Partial outage`. */
  readonly label: string;
  /** Inside a sentence, such as `partial outage`. */
  readonly inSentence: string;
}
