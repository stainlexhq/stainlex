/**
 * The `.stainlex/workspace.json` a Stainless import writes (M19 design appendix §5.2, C3–C5, and
 * design §4.2 step 5).
 */
export interface IStainlessWorkspacePlan {
  /**
   * The Stainless workspace file moved to it, absolute; `null` when the pointer is new or an existing
   * `.stainlex/workspace.json` is rewritten in place.
   */
  sourcePath: string | null;
  /**
   * Whether the file is an existing `.stainlex/workspace.json` the import repoints: an intended
   * rewrite of the user's file, never a leftover of an earlier run.
   */
  isInPlace: boolean;
  /** The file written, absolute. */
  path: string;
  /** Its whole text. */
  text: string;
}
