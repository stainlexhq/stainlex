/** What a person wants to hear of (F50, design part 2 §10.1), as a form says it. */
export interface IScopeChoice {
  /** Whether they want to hear of everything. */
  isWholePage: boolean;
  /** The components they chose, all of them on the page; none for the whole page. */
  componentIds: readonly string[];
}
