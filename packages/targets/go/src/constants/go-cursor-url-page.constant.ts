import { type IPaginationSchemeModel, PaginationKind } from '@stainlex/sdk-model';

import type { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoCursorUrlNavigation, IGoPageScheme } from '../interfaces/i-go-page-scheme.js';
import { findPagePurpose, toPagePlacement, toPageSelector } from './go-page-field.constant.js';
import { toEmptyPageStopLines, toHasNextStopLines } from './go-page-lines.constant.js';

/**
 * The placements of a v1 `cursor_url` page, matched against `toPagePlacement`: no request field
 * with a purpose, and the top-level items and next URL, with an optional `has_next_page`.
 */
const v1Placements = {
  request: /^$/,
  response: /^cursor_url_field:[^.,]+(,has_next_page:[^.,]+)?,items:[^.,]+$/,
} as const;

/**
 * Whether a scheme is a `cursor_url` page v1 writes: SG's v2 lines in L's v1 page shape
 * (SG:packages/pagination/pagination.go:22-75@16d4fcb9; no v1 pin shows the kind, v4 §2.3, PG-7,
 * UNCONFIRMED, U-29).
 *
 * @param scheme - a scheme.
 * @returns whether v1 writes it.
 */
export const isV1CursorUrlPage = (scheme: IPaginationSchemeModel): boolean =>
  scheme.kind === PaginationKind.cursorUrl &&
  v1Placements.request.test(toPagePlacement(scheme.requestProperties)) &&
  v1Placements.response.test(toPagePlacement(scheme.responseProperties));

/**
 * A `cursor_url` page's navigation: the field holding the next page's URL.
 *
 * @param scheme - a `cursor_url` scheme.
 * @param toName - names one wire segment as an exported Go field.
 * @returns the navigation, or `null` when the scheme has no URL field.
 */
export const toCursorUrlNavigation = (
  scheme: IPaginationSchemeModel,
  toName: (wireName: string) => string,
): IGoCursorUrlNavigation | null => {
  const urlField = findPagePurpose(scheme.responseProperties, 'cursor_url_field');
  return urlField === undefined
    ? null
    : { kind: PaginationKind.cursorUrl, selector: toPageSelector(urlField, toName) };
};

/**
 * A `cursor_url` page's `GetNextPage` lines before its request (SG:pagination.go:44-65@16d4fcb9):
 * stop on an empty page, on a present, false `has_next_page` when the scheme has one, and on an
 * empty URL; then parse the URL and apply each of its query pairs on a clone of the request, so
 * the request's path is kept and each key the URL names replaces the request's. Seen on v2; on v1
 * the same lines are UNCONFIRMED (PG-7, U-29).
 *
 * @param page - the page.
 * @param navigation - its URL field.
 * @param surface - the surface written.
 * @returns the lines, tab-indented.
 */
export const toCursorUrlNextPageLines = (
  page: IGoPageScheme,
  navigation: IGoCursorUrlNavigation,
  surface: GoSurface,
): string[] => [
  ...toEmptyPageStopLines(page.itemsFieldName),
  ...(page.hasNextFieldName === null ? [] : toHasNextStopLines(page.hasNextFieldName, surface)),
  `\trawURL := r.${navigation.selector}`,
  '\tif len(rawURL) == 0 {',
  '\t\treturn nil, nil',
  '\t}',
  '',
  '\tcfg := r.cfg.Clone(r.cfg.Context)',
  '',
  '\tparsedURL, err := url.Parse(rawURL)',
  '\tif err != nil {',
  '\t\treturn nil, err',
  '\t}',
  '\tfor key, values := range parsedURL.Query() {',
  '\t\terr = cfg.Apply(option.WithQuery(key, values[0]))',
  '\t\tif err != nil {',
  '\t\t\treturn nil, err',
  '\t\t}',
  '\t}',
];
