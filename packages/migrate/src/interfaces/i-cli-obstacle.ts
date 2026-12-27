/** What stops a `targets.cli` from being built. */
export interface ICliObstacle {
  /** Why, as the end of a sentence. */
  reason: string;
  /** What the user does about it, as a clause. */
  fix: string;
}
