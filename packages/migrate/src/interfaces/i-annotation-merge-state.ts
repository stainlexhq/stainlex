import type { IJsonObject, JsonValue } from '@stainlex/config';

/**
 * What `AnnotationFragmentMergeService` collects while it joins the fragments (M19 design §4.2).
 */
export interface IAnnotationMergeState {
  /** The pagination schemes kept, in the order proposed. */
  schemes: IJsonObject[];
  /** The names of dropped duplicate schemes, mapped to the name of the scheme kept. */
  schemeRenames: Map<string, string>;
  /** Where the pagination list goes among the kept fragments: the position of its first scheme, or `null` when none. */
  schemeIndex: number | null;
  /** The items of each appended list, by dotted key. */
  appendedLists: Map<string, JsonValue[]>;
}
