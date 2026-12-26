import type { PaginationKind } from '@stainlex/sdk-model';

/** One response field of a page type or of a struct it holds. */
export interface IGoPageField {
  /** The wire name, for the `json` tag. */
  wireName: string;
  /** The Go field name. */
  fieldName: string;
  /** The Go type. */
  goType: string;
  /**
   * Whether the field is nullable, which tags it `api:"nullable"` (A:pagination.go:24@80df704;
   * L:pagination.go:16@008aeaf).
   */
  isNullable: boolean;
  /**
   * Whether the config marks it required, which tags it `api:"required"` on v1
   * (L:pagination.go:16@008aeaf); v2 tags no page field required (A:pagination.go:23@80df704).
   */
  isRequired: boolean;
  /**
   * Whether it is the items of a top-level-array response, tagged `json:",inline"` on v2
   * (GG:pagination.go:757@b5bb6af9) and `json:"-,inline"` on v1 (TG:pagination.go:14@d2cad611).
   */
  isInline: boolean;
}

/** An integer header field, parsed into a local at the top of `GetNextPage` (UNCONFIRMED, U-33). */
export interface IGoPageHeaderInteger {
  /** The local's name, for example `headerTotal`. */
  localName: string;
  /** The response header read, for example `X-Total-Count`. */
  headerName: string;
}

/**
 * A struct a page holds as one of its fields: K's `page_info` (K:pagination.go:13-32@4b86a0d), GG's
 * `meta` (GG:packages/pagination/pagination.go:961-975@b5bb6af9), CG's `result_info` and, holding the
 * items, `result` (CG:packages/pagination/pagination.go:17-36, 312-336@08b721e2).
 */
export interface IGoPageStruct {
  /** The struct's name: the page's name, then the field's, for example `EntriesCursorPageInfo`. */
  typeName: string;
  /** Whether it holds the items, so takes the page's type parameter `T` (CG:17@08b721e2). */
  isGeneric: boolean;
  /** Its fields, in config order. */
  fields: readonly IGoPageField[];
}

/** How a page file writes a struct: with the page's type parameter or not, as a page or a holder. */
export interface IGoPageStructShape {
  /** Whether it takes the type parameter `T`: a page, or a holder of the items. */
  isGeneric: boolean;
  /** Whether it is a page type, with its request state, rather than a struct a page holds. */
  isPage: boolean;
}

/** A cursor: the response field read and the query parameter sent back. */
export interface IGoPageCursor {
  /** The cursor's Go expression (`toPageValue`), for example `r.LastID` or `r.PageInfo.After`. */
  value: string;
  /** The wire name of the query parameter the cursor is sent as. */
  paramName: string;
}

/** A `cursor` page's navigation: the next cursor, and the previous one when the scheme pages back. */
export interface IGoCursorNavigation {
  /** The kind. */
  kind: PaginationKind.cursor;
  /** The next-page cursor. */
  next: IGoPageCursor;
  /** The previous-page cursor, or `null` for a scheme that pages forward only. */
  previous: IGoPageCursor | null;
  /**
   * Whether the page holds a previous cursor field, which v1 declares and never reads, with SL's
   * empty-page stop (SL:pagination.go:1154-1156@ae48daa2).
   */
  hasPreviousField: boolean;
  /**
   * Whether the cursors are sent in the JSON body (`param_location: body`) with
   * `option.WithJSONSet` (SL:pagination.go:739-744@ae48daa2, v1; on v2 UNCONFIRMED, PG-4, U-35), rather
   * than in the query.
   */
  isBodyLocated: boolean;
}

/**
 * A `cursor_id` page's navigation: the last item's id sent as the parameter (L:pagination.go:54-56@008aeaf),
 * or the first item's when the request pages back.
 */
export interface IGoCursorIdNavigation {
  /** The kind. */
  kind: PaginationKind.cursorId;
  /** The Go field of an item that holds its id, read by reflection. */
  itemFieldName: string;
  /** The wire name of the query parameter the last item's id is sent as. */
  paramName: string;
  /**
   * The wire name of the parameter a request that pages back carries, sent the first item's id, or
   * `null` for a scheme that pages forward only.
   */
  previousParamName: string | null;
}

/**
 * A `cursor_url` page's navigation: the field holding the next page's URL
 * (SG:packages/pagination/pagination.go:22-75@16d4fcb9).
 */
export interface IGoCursorUrlNavigation {
  /** The kind. */
  kind: PaginationKind.cursorUrl;
  /** The Go expression (`toPageValue`) of the URL, for example `r.Next`. */
  value: string;
  /**
   * Whether the URL is the `rel="next"` target of the `Link` header (by analogy with TypeScript,
   * PG-1, UNCONFIRMED, U-28); either URL's query pairs are applied onto the request's
   * (SG:pagination.go:56-65@16d4fcb9).
   */
  isLinkHeader: boolean;
}

/**
 * A `page_number` page's navigation: the page parameter, and the fields its next page is read and
 * stopped from (GG:packages/pagination/pagination.go:560-604@b5bb6af9; XG:43-77, 387-425@f400f98a).
 */
export interface IGoPageNumberNavigation {
  /** The kind. */
  kind: PaginationKind.pageNumber;
  /** The wire name of the query parameter the next page is sent as, for example `page`. */
  paramName: string;
  /** The Go expression (`toPageValue`) of the current page, or `null` to read the request's page parameter. */
  currentPageValue: string | null;
  /** The Go expression (`toPageValue`) of the stated page total, or `null` for a page with none. */
  totalValue: string | null;
}

/** A `fake_page` page's navigation: none, since the response is not paginated (OG:pagination.go:22-60@a157b3db). */
export interface IGoFakePageNavigation {
  /** The kind. */
  kind: PaginationKind.fakePage;
}

/**
 * An `offset` page's navigation (task 1336, GG:packages/pagination/pagination.go:124-186@b5bb6af9):
 * the query parameter the next offset is sent as, the field holding the stated total when the
 * scheme has one, and the field holding the page's own offset when the scheme has one (task 1395).
 */
export interface IGoOffsetNavigation {
  /** The kind. */
  kind: PaginationKind.offset;
  /** The wire name of the query parameter the next offset is sent as, for example `offset`. */
  paramName: string;
  /** The Go expression (`toPageValue`) of the stated total, for example `r.Count`, or `null` for a page with none. */
  totalValue: string | null;
  /**
   * The Go expression (`toPageValue`) of the page's own offset (`offset_count_start_field`,
   * FG:pagination.go:244@088c68e8), or `null` to read the request's offset parameter.
   */
  startValue: string | null;
}

/** How a page asks for the next one, by its kind. */
export type GoPageNavigation =
  | IGoCursorNavigation
  | IGoCursorIdNavigation
  | IGoCursorUrlNavigation
  | IGoFakePageNavigation
  | IGoOffsetNavigation
  | IGoPageNumberNavigation;

/**
 * A pagination scheme resolved to its page, the same on both surfaces: each surface writes the
 * page's shape (A's `respjson` metadata on v2, L's `<Page>JSON` struct on v1) around it.
 */
export interface IGoPageScheme {
  /** The page type's name, for example `TokenPage`. */
  typeName: string;
  /** The page's top-level response fields, in config order. */
  fields: readonly IGoPageField[];
  /** The Go path of the items array from the page, for example `Data` or `Result.Items`. */
  itemsFieldName: string;
  /** The Go field of `has_next_page`, or `null` for a page with none. */
  hasNextFieldName: string | null;
  /** The structs the page's holder fields are typed by, in config order; empty when every field is top level. */
  structs: readonly IGoPageStruct[];
  /**
   * Whether the page keeps paging past an empty page (`continue_on_empty_items`): `GetNextPage`
   * has no empty-page stop and the auto-pager loops over empty pages (MG:91-115@92cc7230, v2;
   * TG:82-102@d2cad611, v1; the key UNCONFIRMED, PG-3, U-34).
   */
  continuesOnEmptyItems: boolean;
  /** The integer header fields `GetNextPage` parses first; empty for most pages. */
  headerIntegers: readonly IGoPageHeaderInteger[];
  /** How the page asks for the next one. */
  navigation: GoPageNavigation;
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
