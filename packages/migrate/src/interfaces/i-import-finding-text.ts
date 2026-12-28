/**
 * The words of an `Import/*` finding: what it says, what to do, and the vendor doc behind it.
 */
export interface IImportFindingText {
  /** One sentence naming the item and what happens to it. */
  message: string;
  /** What to do next. */
  fix: string;
  /** The vendor doc or rule behind the finding, for `detail`. */
  reason: string;
}
