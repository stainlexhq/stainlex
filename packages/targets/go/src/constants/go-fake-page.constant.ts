import { type IPaginationSchemeModel, PaginationKind } from '@stainlex/sdk-model';

import type { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoPageScheme } from '../interfaces/i-go-page-scheme.js';
import { toPagePlacement } from './go-page-field.constant.js';
import { toEmptyPageStopLines, toHasNextStopLines } from './go-page-lines.constant.js';

/**
 * The placements of a v1 `fake_page` page, matched against `toPagePlacement`: no request field
 * with a purpose, and the top-level items with an optional `has_next_page` (FG:15-50@088c68e8;
 * L:123-160@008aeaf).
 */
const v1Placements = {
  request: /^$/,
  response: /^(has_next_page:[^.,]+,)?items:[^.,]+$/,
} as const;

/**
 * Whether a scheme is a `fake_page` page v1 writes: FG's `SinglePage`
 * (FG:packages/pagination/pagination.go:15-50@088c68e8), or L's with `has_next_page`
 * (L:packages/pagination/pagination.go:123-160@008aeaf).
 *
 * @param scheme - a scheme.
 * @returns whether v1 writes it.
 */
export const isV1FakePage = (scheme: IPaginationSchemeModel): boolean =>
  scheme.kind === PaginationKind.fakePage &&
  v1Placements.request.test(toPagePlacement(scheme.requestProperties)) &&
  v1Placements.response.test(toPagePlacement(scheme.responseProperties));

/**
 * A `fake_page` page's `GetNextPage` lines before its request: stop on an empty page and on a
 * present, false `has_next_page`, then on a request config that is never set, since the response
 * is not paginated (OG:packages/pagination/pagination.go:44-54@a157b3db, v2;
 * FG:packages/pagination/pagination.go:30-40@088c68e8 and L:150-162@008aeaf, v1).
 *
 * @param page - the page.
 * @param surface - the surface written.
 * @returns the lines, tab-indented.
 */
export const toFakePageNextPageLines = (page: IGoPageScheme, surface: GoSurface): string[] => [
  ...toEmptyPageStopLines(page.itemsFieldName),
  ...(page.hasNextFieldName === null
    ? []
    : toHasNextStopLines(page.hasNextFieldName, surface, true)),
  "\t// This page represents a response that isn't actually paginated at the API level",
  '\t// so there will never be a next page.',
  '\tcfg := (*requestconfig.RequestConfig)(nil)',
  '\tif cfg == nil {',
  '\t\treturn nil, nil',
  '\t}',
];
