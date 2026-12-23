import type { ParameterLocation, PaginationKind } from '@stainlex/sdk-model';

import type { IPythonField } from './i-python-field.js';
import type { IPythonPageCursor } from './i-python-page-cursor.js';
import type { IPythonPageHeaderField } from './i-python-page-header-field.js';
import type { IPythonPageKindWriter } from './i-python-page-kind-writer.js';

/**
 * A pagination scheme checked against what the observed SDKs show, and read into the names and
 * fields `PaginationFileService` writes a page class from.
 */
export interface IPythonPageScheme {
  /** The class name without its `Sync` or `Async` prefix, such as `CursorPage`. */
  className: string;
  /** The page kind: `cursor`, `cursor_id`, `cursor_url`, `page_number`, `offset` or `fake_page`. */
  kind: PaginationKind;
  /** The writer of the kind's page, which writes its `next_page_info`. */
  kindWriter: IPythonPageKindWriter;
  /** The Python name of the field holding the items. */
  itemsName: string;
  /**
   * How many of {@link fields} the items field follows, so the class keeps the config order (observed
   * in H alone: A's and L's configs are not pinned).
   */
  itemsPosition: number;
  /** The page's other fields, in config order. */
  fields: readonly IPythonField[];
  /** The `has_next_page` field, or `null` when the scheme has none. */
  hasNextPage: IPythonField | null;
  /**
   * The request parameter a `page_number` page sends its page as, or an `offset` page its offset,
   * spelled as on the wire, or `null` for another kind.
   */
  pageParamName: string | null;
  /** The current page field a `page_number` page reads, or `null` when it has none. */
  currentPageField: IPythonField | null;
  /** The total page count field a `page_number` page stops at, or `null` when it has none. */
  totalPageCountField: IPythonField | null;
  /** The total count field an `offset` page stops at, or `null` when it has none (task 1326). */
  offsetTotalCountField: IPythonField | null;
  /** The field an `offset` page reads its start offset from, or `null` when it reads the request's. */
  offsetStartField: IPythonField | null;
  /** The field a `cursor_url` page reads the next page's URL from, or `null` for another kind. */
  cursorUrlField: IPythonField | null;
  /** Whether the response is the item array itself (`is_top_level_array`), which `build` wraps. */
  itemsFromWholeBody: boolean;
  /** The fields read from a response header, in config order; the page's `build` sets them. */
  headerFields: readonly IPythonPageHeaderField[];
  /** The cursor the next page is requested with, or `null` for a page that never has one. */
  next: IPythonPageCursor | null;
  /** The cursor the previous page is requested with, or `null` when the scheme only pages forward. */
  previous: IPythonPageCursor | null;
  /** The item's field a `cursor_id` scheme reads its cursors from, or `null` for another kind. */
  itemCursorField: IPythonField | null;
  /** Where the next-page parameters are sent: the query, or the JSON body. */
  paramLocation: ParameterLocation;
}
