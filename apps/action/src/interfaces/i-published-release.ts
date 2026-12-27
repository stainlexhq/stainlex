/** One release a run published: what the CLI built on it is raised to (M10 task 833). */
export interface IPublishedRelease {
  /** The released commit. */
  readonly commit: string;
  /** The released version, without a `v`. */
  readonly version: string;
}
