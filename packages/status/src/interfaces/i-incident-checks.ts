/** What the checks say of the components that an open incident is about (F50, design part 2 §6.4 and §6.5). */
export interface IIncidentChecks {
  /** The names of the components that checks watch, in the page's order. */
  watchedNames: readonly string[];
  /** Those of them that fail now. */
  failingNames: readonly string[];
  /** Whether the checks found this trouble, and all of them pass again. */
  isOver: boolean;
  /** When the last of them began to pass; `null` when that is not known. */
  passingSince: number | null;
}
