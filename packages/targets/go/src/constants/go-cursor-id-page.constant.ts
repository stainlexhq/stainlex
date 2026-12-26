import { type IPaginationSchemeModel, PaginationKind } from '@stainlex/sdk-model';

import type { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoCursorIdNavigation, IGoPageScheme } from '../interfaces/i-go-page-scheme.js';
import { findPagePurpose, toPagePlacement } from './go-page-field.constant.js';
import {
  toApplyCursorLines,
  toEmptyPageStopLines,
  toHasNextStopLines,
} from './go-page-lines.constant.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';

/**
 * The placements of L's v1 `cursor_id` page, matched against `toPagePlacement`: the forward id
 * parameter, top level (L:pagination.go:56@008aeaf), and an optional previous one, a plain method
 * parameter never sent (PG-2: no Go pin pages back, OG:119-157@a157b3db, L:41-69); and the
 * top-level items, `has_next_page` and each item's own id (L:14-17, 54).
 */
const v1Placements = {
  request: /^next_cursor_id_param:[^.,]+(,previous_cursor_id_param:[^.,]+)?$/,
  response: /^cursor_item_id:[^.,]+,has_next_page:[^.,]+,items:[^.,]+$/,
} as const;

/**
 * Whether a scheme is L's v1 forward `cursor_id` page (L:pagination.go:14-121@008aeaf), with or
 * without a previous id parameter (written forward only, PG-2).
 *
 * @param scheme - a scheme.
 * @returns whether v1 writes it as L does.
 */
export const isV1CursorIdPage = (scheme: IPaginationSchemeModel): boolean =>
  scheme.kind === PaginationKind.cursorId &&
  v1Placements.request.test(toPagePlacement(scheme.requestProperties)) &&
  v1Placements.response.test(toPagePlacement(scheme.responseProperties));

/**
 * A `cursor_id` page's navigation: the item field whose value is sent, and its parameter.
 *
 * @param scheme - a `cursor_id` scheme.
 * @param toName - names one wire segment as an exported Go field.
 * @returns the navigation, or `null` when the item id or its parameter is missing.
 */
export const toCursorIdNavigation = (
  scheme: IPaginationSchemeModel,
  toName: (wireName: string) => string,
): IGoCursorIdNavigation | null => {
  const itemId = findPagePurpose(scheme.responseProperties, 'cursor_item_id');
  const param = findPagePurpose(scheme.requestProperties, 'next_cursor_id_param');
  return itemId === undefined || param === undefined
    ? null
    : {
        kind: PaginationKind.cursorId,
        itemFieldName: toName(itemId.wireName),
        paramName: param.wireName,
      };
};

/**
 * A `cursor_id` page's `GetNextPage` lines before its request: stop on an empty page and on a
 * present, false `has_next_page`, then send the last item's id, read by reflection, as the
 * parameter (L:pagination.go:41-60@008aeaf, v1; OG:pagination.go:127-146@a157b3db, v2).
 *
 * @param page - the page.
 * @param navigation - its item id and parameter.
 * @param surface - the surface written.
 * @returns the lines, tab-indented.
 */
export const toCursorIdNextPageLines = (
  page: IGoPageScheme,
  navigation: IGoCursorIdNavigation,
  surface: GoSurface,
): string[] => [
  ...toEmptyPageStopLines(page.itemsFieldName),
  ...(page.hasNextFieldName === null
    ? []
    : toHasNextStopLines(page.hasNextFieldName, surface, true)),
  `\titems := r.${page.itemsFieldName}`,
  '\tif items == nil || len(items) == 0 {',
  '\t\treturn nil, nil',
  '\t}',
  '\tcfg := r.cfg.Clone(r.cfg.Context)',
  '\tvalue := reflect.ValueOf(items[len(items)-1])',
  `\tfield := value.FieldByName(${toGoStringLiteral(navigation.itemFieldName)})`,
  ...toApplyCursorLines(navigation.paramName, 'field.Interface().(string)', '\t'),
];
