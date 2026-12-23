import type { IGoPageField, IGoPageOffset } from './i-go-page-scheme.js';

/** A struct a v1 page holds as one of its fields, as K's `page_info` (K:pagination.go:13-32@4b86a0d). */
export interface IGoV1PageStruct {
  /** The struct's name: the page's name, then the field's, for example `EntriesCursorPageInfo`. */
  typeName: string;
  /** Its fields, in config order. */
  fields: readonly IGoV1PageField[];
}

/** One field of a v1 page type or of a struct it holds. */
export interface IGoV1PageField extends IGoPageField {
  /** Whether the config marks it required, which tags it `api:"required"` (L:pagination.go:16@008aeaf). */
  isRequired: boolean;
}

/**
 * A pagination scheme resolved to a v1 page, in one of the forms a pinned v1 SDK shows whole
 * (task 464-P): L's forward `cursor_id` page, K's top-level next-cursor page, or K's next-cursor
 * page whose cursor sits in a struct field; or an offset page, ported from the v2 one (task 1336,
 * UNCONFIRMED on v1).
 */
export interface IGoV1PageScheme {
  /** The page type's name, for example `CursorPage`. */
  typeName: string;
  /** The page's response fields, in config order. */
  fields: readonly IGoV1PageField[];
  /** The Go field of the items array. */
  itemsFieldName: string;
  /** The Go field of `has_next_page`, or `null` for a page with none (K). */
  hasNextFieldName: string | null;
  /** The wire name of the query parameter the next cursor, or the next offset, is sent as. */
  nextParamName: string;
  /**
   * The Go field of the last item that holds its id, sent as the cursor (`cursor_id`, L), or `null`
   * when the page holds the cursor.
   */
  itemCursorFieldName: string | null;
  /** The selector of the page's next cursor from `r`, for example `PageInfo.After`; `null` for `cursor_id`. */
  nextCursorSelector: string | null;
  /** The struct the next cursor sits in, or `null` when it sits on the page. */
  cursorStruct: IGoV1PageStruct | null;
  /** The offset an offset page sends and its total, or `null` for a cursor page. */
  offset: IGoPageOffset | null;
}
