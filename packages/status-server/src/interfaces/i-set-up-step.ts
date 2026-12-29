/** One step of the checklist on Home (F50, design part 2 §9.1). */
export interface ISetUpStep {
  /** Whether it is done. */
  isDone: boolean;
  /** What to do. */
  title: string;
  /** Why, or how. */
  text: string;
  /** What there is once it is done. */
  doneTitle: string;
  /** The screen where it is done; `null` for a step on the server. */
  path: string | null;
}
