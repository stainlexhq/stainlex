import type { ParameterLocation } from '@stainlex/sdk-model';

import type { IPythonField } from './i-python-field.js';
import type { IPythonPageCursor } from './i-python-page-cursor.js';
import type { IPythonPageField } from './i-python-page-field.js';
import type { IPythonPageHeaderField } from './i-python-page-header-field.js';
import type { IPythonPageHolder } from './i-python-page-holder.js';
import type { IPythonPageKindWriter } from './i-python-page-kind-writer.js';

/**
 * A pagination scheme checked against what the observed SDKs show, and read into the names and
 * fields `PaginationFileService` writes a page class from.
 */
export interface IPythonPageScheme {
  /** The class name without its `Sync` or `Async` prefix, such as `CursorPage`. */
  className: string;
  /**
   * The writer of the scheme's kind (`cursor`, `cursor_id`, `cursor_url`, `page_number`, `offset` or
   * `fake_page`), which writes its `next_page_info`.
   */
  kindWriter: IPythonPageKindWriter;
  /** The Python name of the field holding the items: the last of {@link items}' member path. */
  itemsName: string;
  /** The items field's wire name: the key `build` sets a top-level-array body under. */
  itemsWireName: string;
  /** The field holding the items, on the page or in a holder. */
  items: IPythonPageField;
  /**
   * The page's own fields in config order (observed in H alone: A's and L's configs are not pinned),
   * the items and the holders among them.
   */
  fields: readonly IPythonField[];
  /**
   * The fields holding other page fields, each written as a model, in config order: a holder
   * before the holders inside it.
   */
  holders: readonly IPythonPageHolder[];
  /** The `has_next_page` field, or `null` when the scheme has none. */
  hasNextPage: IPythonPageField | null;
  /**
   * The request parameter a `page_number` page sends its page as, or an `offset` page its offset,
   * spelled as on the wire, or `null` for another kind.
   */
  pageParamName: string | null;
  /** The current page field a `page_number` page reads, or `null` when it has none. */
  currentPageField: IPythonPageField | null;
  /** The total page count field a `page_number` page stops at, or `null` when it has none. */
  totalPageCountField: IPythonPageField | null;
  /** The total count field an `offset` page stops at, or `null` when it has none (task 1326). */
  offsetTotalCountField: IPythonPageField | null;
  /** The field an `offset` page reads its start offset from, or `null` when it reads the request's. */
  offsetStartField: IPythonPageField | null;
  /** The field a `cursor_url` page reads the next page's URL from, or `null` for another kind. */
  cursorUrlField: IPythonPageField | null;
  /**
   * Whether an empty page goes on to the next while one can be requested (`continue_on_empty_items`),
   * which `has_next_page` reads from `next_page_info` alone.
   */
  continuesOnEmptyItems: boolean;
  /** Whether the response is the item array itself (`is_top_level_array`), which `build` wraps. */
  itemsFromWholeBody: boolean;
  /** The fields read from a response header, in config order; the page's `build` sets them. */
  headerFields: readonly IPythonPageHeaderField[];
  /**
   * The cursor the next page is requested with, or `null` for a kind that requests it with no cursor
   * (`page_number`, `offset`, `cursor_url`) or never pages (`fake_page`).
   */
  next: IPythonPageCursor | null;
  /** The cursor the previous page is requested with, or `null` when the scheme only pages forward. */
  previous: IPythonPageCursor | null;
  /** The item's field a `cursor_id` scheme reads its cursors from, or `null` for another kind. */
  itemCursorField: IPythonField | null;
  /** Where the next-page parameters are sent: the query, or the JSON body. */
  paramLocation: ParameterLocation;
}
