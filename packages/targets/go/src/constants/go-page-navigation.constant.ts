import { type IPaginationSchemeModel, PaginationKind } from '@stainlex/sdk-model';

import type { GoSurface } from '../enums/go-surface.enum.js';
import type { GoPageNavigation, IGoPageScheme } from '../interfaces/i-go-page-scheme.js';
import { toCursorIdNavigation, toCursorIdNextPageLines } from './go-cursor-id-page.constant.js';
import { toCursorNavigation, toCursorNextPageLines } from './go-cursor-page.constant.js';
import { toCursorUrlNavigation, toCursorUrlNextPageLines } from './go-cursor-url-page.constant.js';
import { toOffsetNavigation, toOffsetNextPageLines } from './go-offset-page.constant.js';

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
    case PaginationKind.fakePage:
      return null;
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
export const toNextPageLines = (page: IGoPageScheme, surface: GoSurface): string[] => {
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
  }
};
