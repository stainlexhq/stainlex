/** What of an open page can be used again when a newer one is shown (F50, design part 1 §5.2). */
export interface IReusableElements {
  /** The open page's elements, by their `data-status-key`. */
  byKey: ReadonlyMap<string, Element>;
  /** The keys the newer page has. */
  wantedKeys: ReadonlySet<string>;
}
