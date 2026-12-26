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
 * parameter, top level (L:pagination.go:56@008aeaf), and an optional previous one, by which a request
 * that carries it pages back (F13 contract 2, `toCursorIdNextPageLines`); and the top-level items, `has_next_page` and each item's own id (L:14-17, 54).
 */
const v1Placements = {
  request: /^next_cursor_id_param:[^.,]+(,previous_cursor_id_param:[^.,]+)?$/,
  response: /^cursor_item_id:[^.,]+,has_next_page:[^.,]+,items:[^.,]+$/,
} as const;

/**
 * Whether a scheme is L's v1 `cursor_id` page (L:pagination.go:14-121@008aeaf), with or without a
 * previous id parameter.
 *
 * @param scheme - a scheme.
 * @returns whether v1 writes it as L does.
 */
export const isV1CursorIdPage = (scheme: IPaginationSchemeModel): boolean =>
  scheme.kind === PaginationKind.cursorId &&
  v1Placements.request.test(toPagePlacement(scheme.requestProperties)) &&
  v1Placements.response.test(toPagePlacement(scheme.responseProperties));

/**
 * A `cursor_id` page's navigation: the item field whose value is sent, and the parameters it is sent as.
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
  const previousParam = findPagePurpose(scheme.requestProperties, 'previous_cursor_id_param');
  return itemId === undefined || param === undefined
    ? null
    : {
        kind: PaginationKind.cursorId,
        itemFieldName: toName(itemId.wireName),
        paramName: param.wireName,
        previousParamName: previousParam?.wireName ?? null,
      };
};

/**
 * A `cursor_id` page's `GetNextPage` lines before its request: stop on an empty page and on a
 * present, false `has_next_page`, then send the last item's id, read by reflection, as the
 * parameter (L:pagination.go:41-60@008aeaf, v1; OG:pagination.go:127-146@a157b3db, v2). A request
 * that carries the scheme's previous parameter pages back instead: it sends the first item's id as
 * that parameter, as F13 contract 2 says and as the TypeScript and Python targets do.
 *
 * @param page - the page.
 * @param navigation - its item id and parameter.
 * @param surface - the surface written.
 * @returns the lines, tab-indented.
 * @remarks
 * No Go pin pages back (PG-2): its next request carries the caller's previous parameter beside the
 * next one, which asks for another page than the one before (R-G). The form of the choice is A's, for
 * a `cursor` page (A:pagination.go:55-75@80df704).
 */
export const toCursorIdNextPageLines = (
  page: IGoPageScheme,
  navigation: IGoCursorIdNavigation,
  surface: GoSurface,
): string[] => {
  const { itemFieldName, paramName, previousParamName } = navigation;
  const toSendLines = (item: string, sentAs: string, indent: string): string[] => [
    `${indent}value := reflect.ValueOf(${item})`,
    `${indent}field := value.FieldByName(${toGoStringLiteral(itemFieldName)})`,
    ...toApplyCursorLines(sentAs, 'field.Interface().(string)', indent),
  ];
  const lastItem = 'items[len(items)-1]';
  return [
    ...toEmptyPageStopLines(page.itemsFieldName),
    ...(page.hasNextFieldName === null
      ? []
      : toHasNextStopLines(page.hasNextFieldName, surface, true)),
    `\titems := r.${page.itemsFieldName}`,
    '\tif items == nil || len(items) == 0 {',
    '\t\treturn nil, nil',
    '\t}',
    '\tcfg := r.cfg.Clone(r.cfg.Context)',
    ...(previousParamName === null
      ? toSendLines(lastItem, paramName, '\t')
      : [
          `\tif r.cfg.Request.URL.Query().Has(${toGoStringLiteral(previousParamName)}) {`,
          ...toSendLines('items[0]', previousParamName, '\t\t'),
          '\t} else {',
          ...toSendLines(lastItem, paramName, '\t\t'),
          '\t}',
        ]),
  ];
};
