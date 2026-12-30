/** One line of facts under the title of a mail, such as the start or the components. */
export interface IMailFact {
  /** What it is. */
  label: string;
  /** What it says; one line each. */
  values: readonly string[];
}
