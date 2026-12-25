/**
 * The fields an `x-fern-pagination` value names, as the property names under `$request` and
 * `$response`, or `null` for a key it does not set
 * (https://buildwithfern.com/learn/api-definitions/openapi/extensions/pagination, retrieved 2026-12-24).
 */
export interface IFernPaginationFields {
  /** `cursor`: the request parameter that carries the cursor. */
  cursor: string | null;
  /** `next_cursor`: the response field that holds the next cursor. */
  nextCursor: string | null;
  /** `offset`: the request parameter that carries the offset or the page number. */
  offset: string | null;
  /** `step`: the request parameter that carries the page size. */
  step: string | null;
  /** `results`: the response field that holds the items. */
  results: string | null;
  /** `has-next-page`: the response boolean that says more pages exist. */
  hasNextPage: string | null;
  /** `next_uri`: the response field that holds the next page's URL. */
  nextUri: string | null;
  /** `next_path`: the response field that holds the next page's path. */
  nextPath: string | null;
}
