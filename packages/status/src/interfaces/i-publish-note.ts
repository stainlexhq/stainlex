/** What the database knows about publishing (F50, design part 1 §5.1, appendix §A, table `publication`). */
export interface IPublishNote {
  /** The highest serial number a pass was given, whether or not it got to its end; 0 before the first. */
  serial: number;
  /** The page's revision that was last known to be public; 0 before the first. */
  publishedRevision: number;
  /** The mark of the change that `publish.json` names; `null` before the first. */
  publishedChangeMark: string | null;
  /** When a pass began that did not get to its end, in milliseconds since 1970; `null` when the last one did. */
  passStartedAt: number | null;
}
