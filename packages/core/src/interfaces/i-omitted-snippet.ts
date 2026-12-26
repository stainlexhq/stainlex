/** One cause for which a method's code sample was left out of a language (R-N). */
export interface IOmittedSnippet {
  /** The method's dotted path, for example `pets.create`. */
  method: string;
  /** Why, worded to follow `because` and without the method's name (`ITargetWarning.cause`). */
  cause: string;
}
