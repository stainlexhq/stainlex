/**
 * One entry of a source's `overlays` list in `workflow.yaml`.
 */
export interface ISpeakeasyWorkflowOverlay {
  /** The entry's place in the list, for a finding's key path. */
  index: number;
  /** Where the overlay is (`location`), or `null` for an entry that names none, such as `fallbackCodeSamples`. */
  location: string | null;
}
