import {
  type IPaginationPropertyModel,
  type IPaginationSchemeModel,
  PaginationKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { GoSurface } from '../enums/go-surface.enum.js';
import type {
  IGoCursorNavigation,
  IGoPageCursor,
  IGoPageScheme,
} from '../interfaces/i-go-page-scheme.js';
import { findPagePurpose, toPagePlacement, toPageSelector } from './go-page-field.constant.js';
import {
  toApplyQueryLines,
  toEmptyPageStopLines,
  toHasNextStopLines,
} from './go-page-lines.constant.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';

/** The response purposes a cursor page holds besides its items and `has_next_page`. */
const cursorFieldPurposes: readonly string[] = ['next_cursor_field', 'previous_cursor_field'];

/**
 * The placements of K's v1 next-cursor pages, matched against `toPagePlacement`: the request's
 * one top-level next-cursor parameter (K:pagination.go:67@4b86a0d), and the response's items with
 * a top-level next cursor (K:255-258) or one in a struct field holding nothing else (K:13-16, 34-37).
 */
const v1Placements = {
  request: /^next_cursor_param:[^.,]+$/,
  response: /^items:[^.,]+,next_cursor_field:[^.,]+$/,
  nestedResponse: /^holder:([^.,]+),items:[^.,]+,next_cursor_field:\1\.[^.,]+$/,
} as const;

/**
 * Lists what a v2 page of any kind but `offset` lacks of A's cursor pages
 * (A:packages/pagination/pagination.go:21-350@80df704): `has_next_page`, and a previous cursor
 * field with its parameter (or neither).
 *
 * @param scheme - a scheme that is not `offset`.
 * @returns the problems; empty when A's fields are there.
 */
export const listCursorFieldProblems = (scheme: IPaginationSchemeModel): string[] => {
  const previousField = findPagePurpose(scheme.responseProperties, 'previous_cursor_field');
  const previousParam = findPagePurpose(scheme.requestProperties, 'previous_cursor_param');
  return [
    ...(findPagePurpose(scheme.responseProperties, 'has_next_page') === undefined
      ? ['no has_next_page field']
      : []),
    ...((previousField === undefined) === (previousParam === undefined)
      ? []
      : ['a previous cursor field without its parameter, or the reverse']),
  ];
};

/**
 * Lists a v2 cursor page's fields whose purpose or type no pin shows: items an array, cursors
 * strings, `has_next_page` a boolean (A:pagination.go:21-350@80df704), and every cursor parameter
 * a string.
 *
 * @param scheme - a scheme that is not `offset`.
 * @param toPrimitiveType - the Go type of a primitive, `null` for any other type.
 * @returns the problems; empty when every field is one A shows.
 */
export const listCursorTypeProblems = (
  scheme: IPaginationSchemeModel,
  toPrimitiveType: (type: TypeReference) => string | null,
): string[] => {
  const isWrittenResponseField = (property: IPaginationPropertyModel): boolean => {
    const goType = toPrimitiveType(property.type);
    const purpose = property.paginationPurpose ?? '';
    return (
      (purpose === 'items' && property.type.kind === TypeReferenceKind.array) ||
      (purpose === 'has_next_page' && goType === 'bool') ||
      (cursorFieldPurposes.includes(purpose) && goType === 'string')
    );
  };
  const describeType = (type: TypeReference): string =>
    type.kind === TypeReferenceKind.primitive ? type.primitive : type.kind;
  const responseProblems = scheme.responseProperties
    .filter((property) => !isWrittenResponseField(property))
    .map(
      ({ wireName, paginationPurpose, type }) =>
        `field ${wireName} of purpose ${paginationPurpose ?? 'none'} and type ${describeType(type)}`,
    );
  const requestProblems = scheme.requestProperties
    .filter(({ paginationPurpose }) => paginationPurpose?.endsWith('_cursor_param') === true)
    .filter(({ type }) => toPrimitiveType(type) !== 'string')
    .map(({ wireName }) => `cursor parameter ${wireName} that is not a string`);
  return [...responseProblems, ...requestProblems];
};

/**
 * Whether a `cursor` scheme is one of K's v1 pages (K:pagination.go:13-133, 255-354@4b86a0d): a
 * top-level next-cursor parameter, and the items with a next cursor at the top level or in a
 * struct field holding only it.
 *
 * @param scheme - a scheme.
 * @returns whether v1 writes it as K does.
 */
export const isV1CursorPage = (scheme: IPaginationSchemeModel): boolean => {
  const response = toPagePlacement(scheme.responseProperties);
  return (
    scheme.kind === PaginationKind.cursor &&
    v1Placements.request.test(toPagePlacement(scheme.requestProperties)) &&
    (v1Placements.response.test(response) || v1Placements.nestedResponse.test(response))
  );
};

/**
 * A cursor page's navigation: the next cursor read and its parameter, and the previous ones when
 * the scheme has both.
 *
 * @param scheme - a `cursor` scheme.
 * @param toName - names one wire segment as an exported Go field.
 * @returns the navigation, or `null` when the next cursor or its parameter is missing.
 */
export const toCursorNavigation = (
  scheme: IPaginationSchemeModel,
  toName: (wireName: string) => string,
): IGoCursorNavigation | null => {
  const toCursor = (fieldPurpose: string, paramPurpose: string): IGoPageCursor | null => {
    const field = findPagePurpose(scheme.responseProperties, fieldPurpose);
    const param = findPagePurpose(scheme.requestProperties, paramPurpose);
    return field === undefined || param === undefined
      ? null
      : { selector: toPageSelector(field, toName), paramName: param.wireName };
  };
  const next = toCursor('next_cursor_field', 'next_cursor_param');
  return next === null
    ? null
    : {
        kind: PaginationKind.cursor,
        next,
        previous: toCursor('previous_cursor_field', 'previous_cursor_param'),
      };
};

/**
 * A cursor page's `GetNextPage` lines before its request. v2 stops on an empty page first
 * (A:48-50@80df704), v1 does not (K:61-66@4b86a0d); then a present, false `has_next_page` stops
 * (A:52-54). A forward-only page reads the next cursor, stops when it is empty and sends it
 * (A:165-181, 271-287@80df704; K:61-67@4b86a0d); a page with a previous cursor sends the
 * previous one when the request already carried its parameter, else the next one (A:55-75).
 *
 * @param page - the page.
 * @param navigation - its cursors.
 * @param surface - the surface written.
 * @returns the lines, tab-indented.
 */
export const toCursorNextPageLines = (
  page: IGoPageScheme,
  navigation: IGoCursorNavigation,
  surface: GoSurface,
): string[] => {
  const openingLines = [
    ...(surface === GoSurface.v2 ? toEmptyPageStopLines(page.itemsFieldName) : []),
    ...(page.hasNextFieldName === null ? [] : toHasNextStopLines(page.hasNextFieldName, surface)),
  ];
  const { next, previous } = navigation;
  if (previous === null) {
    return [
      ...openingLines,
      `\tnext := r.${next.selector}`,
      '\tif len(next) == 0 {',
      '\t\treturn nil, nil',
      '\t}',
      '\tcfg := r.cfg.Clone(r.cfg.Context)',
      ...toApplyQueryLines(next.paramName, 'next', '\t'),
    ];
  }
  const sendLines = (cursor: IGoPageCursor): string[] => [
    `\t\tnext := r.${cursor.selector}`,
    '\t\tif next == "" {',
    '\t\t\treturn nil, nil',
    '\t\t}',
    ...toApplyQueryLines(cursor.paramName, 'next', '\t\t'),
  ];
  return [
    ...openingLines,
    '\tcfg := r.cfg.Clone(r.cfg.Context)',
    `\tif r.cfg.Request.URL.Query().Has(${toGoStringLiteral(previous.paramName)}) {`,
    ...sendLines(previous),
    '\t} else {',
    ...sendLines(next),
    '\t}',
  ];
};
