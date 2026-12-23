import { type IPaginationSchemeModel, PaginationKind } from '@stainlex/sdk-model';

import type { GoSurface } from '../enums/go-surface.enum.js';
import type { GoPageNavigation, IGoPageScheme } from '../interfaces/i-go-page-scheme.js';
import { toCursorIdNavigation, toCursorIdNextPageLines } from './go-cursor-id-page.constant.js';
import { toCursorNavigation, toCursorNextPageLines } from './go-cursor-page.constant.js';
import { toCursorUrlNavigation, toCursorUrlNextPageLines } from './go-cursor-url-page.constant.js';
import { toFakePageNextPageLines } from './go-fake-page.constant.js';
import { toOffsetNavigation, toOffsetNextPageLines } from './go-offset-page.constant.js';
import {
  toPageNumberNavigation,
  toPageNumberNextPageLines,
} from './go-page-number-page.constant.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';

/**
 * Resolves how a scheme's page asks for the next one, by its kind's module. Which schemes a
 * surface writes is its scheme service's check; this only reads the fields.
 *
 * @param scheme - a configured scheme.
 * @param toName - names one wire segment as an exported Go field.
 * @returns the navigation, or `null` for a kind no module writes or a field its next request
 *   needs that is missing.
 */
export const toPageNavigation = (
  scheme: IPaginationSchemeModel,
  toName: (wireName: string) => string,
): GoPageNavigation | null => {
  switch (scheme.kind) {
    case PaginationKind.cursor:
      return toCursorNavigation(scheme, toName);
    case PaginationKind.cursorId:
      return toCursorIdNavigation(scheme, toName);
    case PaginationKind.offset:
      return toOffsetNavigation(scheme, toName);
    case PaginationKind.cursorUrl:
      return toCursorUrlNavigation(scheme, toName);
    case PaginationKind.pageNumber:
      return toPageNumberNavigation(scheme, toName);
    case PaginationKind.fakePage:
      return { kind: PaginationKind.fakePage };
  }
};

/**
 * A page's `GetNextPage` lines before its request, by its kind's module: the stops, then the
 * next request's parameter applied on a clone of the request config `cfg`. The lines are the
 * same on both surfaces but for the presence test of `has_next_page` and the stops each pin
 * shows; the surface writes the page's shape around them.
 *
 * @param page - a resolved page.
 * @param surface - the surface written.
 * @returns the lines, tab-indented, ending before `var raw *http.Response`.
 */
const toKindNextPageLines = (page: IGoPageScheme, surface: GoSurface): string[] => {
  const { navigation } = page;
  switch (navigation.kind) {
    case PaginationKind.cursor:
      return toCursorNextPageLines(page, navigation, surface);
    case PaginationKind.cursorId:
      return toCursorIdNextPageLines(page, navigation, surface);
    case PaginationKind.cursorUrl:
      return toCursorUrlNextPageLines(page, navigation, surface);
    case PaginationKind.offset:
      return toOffsetNextPageLines(page, navigation);
    case PaginationKind.pageNumber:
      return toPageNumberNextPageLines(page, navigation, surface);
    case PaginationKind.fakePage:
      return toFakePageNextPageLines(page, surface);
  }
};

/**
 * Whether a page's next-page lines call `strconv`: an offset page parses and formats its offset
 * (GG:pagination.go:152-160@b5bb6af9), and a `page_number` page with no current page field parses
 * the request's page (GG:585@b5bb6af9).
 *
 * @param page - a resolved page.
 * @returns whether the page file imports `strconv` for it.
 */
const isRequestValueParsed = ({ navigation }: IGoPageScheme): boolean =>
  navigation.kind === PaginationKind.offset ||
  (navigation.kind === PaginationKind.pageNumber && navigation.currentPageValue === null);

/**
 * Whether a page reads its next URL from the `Link` header, whose lines call `strings` and replace
 * the request's query without `option` (PG-1, UNCONFIRMED, U-28).
 *
 * @param page - a resolved page.
 * @returns whether it is a `Link` header page.
 */
const isLinkHeaderPage = ({ navigation }: IGoPageScheme): boolean =>
  navigation.kind === PaginationKind.cursorUrl && navigation.isLinkHeader;

/**
 * Whether a page's next-page lines call the `option` package: every page but a `page_number` page,
 * which sets its query directly (GG:pagination.go:589-592@b5bb6af9), and a `fake_page` page, which
 * never asks for a next page (OG:pagination.go:48-54@a157b3db).
 *
 * @param page - a resolved page.
 * @returns whether the page file imports `option` for it.
 */
const isOptionApplied = (page: IGoPageScheme): boolean =>
  page.navigation.kind !== PaginationKind.pageNumber &&
  page.navigation.kind !== PaginationKind.fakePage &&
  !isLinkHeaderPage(page);

/**
 * The imports a page file needs for its pages, in either surface: `net/http`, the standard packages
 * each kind's lines call, the JSON and request-config packages, and `option` when a page applies
 * one. The v2 file adds its `param` and `respjson` packages after these.
 *
 * @param pages - the written pages.
 * @param modulePath - the SDK's module path.
 * @returns the import paths, standard library first.
 */
export const listPageImports = (pages: readonly IGoPageScheme[], modulePath: string): string[] => {
  const hasKind = (kind: PaginationKind): boolean =>
    pages.some(({ navigation }) => navigation.kind === kind);
  return [
    'net/http',
    ...(hasKind(PaginationKind.cursorUrl) ? ['net/url'] : []),
    ...(hasKind(PaginationKind.cursorId) ? ['reflect'] : []),
    ...(hasKind(PaginationKind.pageNumber) ? ['context', 'fmt'] : []),
    ...(pages.some(isRequestValueParsed) ||
    pages.some(({ headerIntegers }) => headerIntegers.length > 0)
      ? ['strconv']
      : []),
    ...(pages.some(isLinkHeaderPage) ? ['strings'] : []),
    `${modulePath}/internal/apijson`,
    `${modulePath}/internal/requestconfig`,
    ...(pages.some(isOptionApplied) ? [`${modulePath}/option`] : []),
  ];
};

/**
 * A page's `GetNextPage` lines before its request: each integer header parsed into its local
 * (`strconv.ParseInt`, `0` when absent or not a number; UNCONFIRMED, U-33), then its kind's lines.
 *
 * @param page - a resolved page.
 * @param surface - the surface written.
 * @returns the lines, tab-indented, ending before `var raw *http.Response`.
 */
export const toNextPageLines = (page: IGoPageScheme, surface: GoSurface): string[] => [
  ...page.headerIntegers.map(
    ({ localName, headerName }) =>
      `\t${localName}, _ := strconv.ParseInt(r.res.Header.Get(${toGoStringLiteral(headerName)}), 10, 64)`,
  ),
  ...toKindNextPageLines(page, surface),
];
