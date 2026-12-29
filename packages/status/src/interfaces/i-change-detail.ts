import type { IChangeText } from './i-change-text.js';

/** What the `detailJson` column of `change` holds (F50, appendix §A). */
export interface IChangeDetail {
  /** The page's revision this change made; `null` for a change outside the page content, which makes none. */
  revision: number | null;
  /** What the maker typed or chose. */
  writtenTexts: readonly IChangeText[];
  /** What stood there before, for the fields whose old value must not be lost. */
  replacedTexts: readonly IChangeText[];
}
