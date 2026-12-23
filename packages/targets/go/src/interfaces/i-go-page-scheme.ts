/** One response field of a page type. */
export interface IGoPageField {
  /** The wire name, for the `json` tag. */
  wireName: string;
  /** The Go field name. */
  fieldName: string;
  /** The Go type. */
  goType: string;
  /** Whether the field is nullable, which tags it `api:"nullable"` (A:pagination.go:24@80df704). */
  isNullable: boolean;
}

/** A cursor: the response field read and the query parameter sent back. */
export interface IGoPageCursor {
  /** The Go field of the page that holds the cursor. */
  fieldName: string;
  /** The wire name of the query parameter the cursor is sent as. */
  paramName: string;
}

/**
 * An offset page's paging state (task 1336, GG:packages/pagination/pagination.go:124-186@b5bb6af9):
 * the query parameter the next offset is sent as, and the field holding the stated total.
 */
export interface IGoPageOffset {
  /** The wire name of the query parameter the next offset is sent as, for example `offset`. */
  paramName: string;
  /** The Go field of the page that holds the total, for example `Count`. */
  totalFieldName: string;
}

/** A pagination scheme resolved to what its page type is written from. */
export interface IGoPageScheme {
  /** The page type's name, for example `TokenPage`. */
  typeName: string;
  /** The response fields in config order, the items first when the config puts them first. */
  fields: readonly IGoPageField[];
  /** The Go field of the items array. */
  itemsFieldName: string;
  /** The Go field of `has_next_page`, or `null` for an offset page, which has none. */
  hasNextFieldName: string | null;
  /** The next-page cursor, or `null` for an offset page. */
  next: IGoPageCursor | null;
  /** The previous-page cursor, or `null` for a scheme that pages forward only. */
  previous: IGoPageCursor | null;
  /** The offset an offset page sends and its total, or `null` for a cursor page. */
  offset: IGoPageOffset | null;
}

/** A scheme's resolution: the page it is written as, or why it is not written. */
export interface IGoPageSchemeResolution {
  /** The page, or `null` when `problems` is not empty. */
  page: IGoPageScheme | null;
  /** What the writer cannot write of the scheme; empty when it is written. */
  problems: readonly string[];
}

/** The Go types a paged method names. */
export interface IGoPagedTypes {
  /** The page type, for example `pagination.Page[FileMetadata]`. */
  pageType: string;
  /** The auto-pager type, for example `pagination.PageAutoPager[FileMetadata]`. */
  autoPagerType: string;
  /** The auto-pager constructor, for example `pagination.NewPageAutoPager`. */
  autoPagerConstructor: string;
}
