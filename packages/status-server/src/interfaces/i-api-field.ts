/** One field of what a call takes or answers, as the reference shows it (F50, D264). */
export interface IApiField {
  /** Its key. */
  name: string;
  /** What kind of value it holds, such as `string or null`. */
  type: string;
  /** Whether the call needs it, or whether it is not always there; empty for the usual case. */
  note: string;
  /** What it means, with names in backticks. */
  text: string;
  /** The words it can be; none when it is free. */
  words: readonly string[];
  /** The fields inside it. */
  fields: readonly IApiField[];
}
