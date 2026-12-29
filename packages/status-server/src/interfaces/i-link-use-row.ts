/** One sign-in with a link of the host, as the change log has it. */
export interface ILinkUseRow {
  /** What the person is called who signed in. */
  readonly name: string;
  /** When, in milliseconds since 1970. */
  readonly at: number;
}
