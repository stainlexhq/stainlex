/** One part of a tool's answer. */
export interface IMcpContent {
  /** What it is: `text` for a text. */
  type: string;
  /** The text; absent for any other part. */
  text?: string;
}
