import {
  HttpMethod,
  type IMethodModel,
  type IPaginationPropertyModel,
  type IPaginationSchemeModel,
  PaginationKind,
  ParameterLocation,
  RequestEncoding,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { GoSurface } from '../enums/go-surface.enum.js';
import type {
  IGoCursorNavigation,
  IGoPageCursor,
  IGoPageScheme,
} from '../interfaces/i-go-page-scheme.js';
import { findPagePurpose, toPagePlacement, toPageValue } from './go-page-field.constant.js';
import {
  toApplyCursorLines,
  toEmptyPageStopLines,
  toHasNextStopLines,
} from './go-page-lines.constant.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';

/**
 * The string response purposes a cursor page holds besides its items and `has_next_page`: its
 * cursors, a `cursor_id` page's item id (OG:pagination.go:144@a157b3db) and a `cursor_url` page's
 * next URL (SG:pagination.go:23@16d4fcb9).
 */
const cursorFieldPurposes: readonly string[] = [
  'next_cursor_field',
  'previous_cursor_field',
  'cursor_item_id',
  'cursor_url_field',
];

/** The cursor parameters, each sent or declared as a string. */
const cursorParamPattern = /_cursor(_id)?_param$/;

/**
 * The placements of the v1 next-cursor pages, matched against `toPagePlacement`: the request's
 * top-level next-cursor parameter (K:pagination.go:67@4b86a0d) and an optional previous one, a
 * plain method parameter never sent (SL:pagination.go:1123-1162@ae48daa2, PG-2), and the
 * response's items with a next cursor (K:255-258), once `v1OptionalResponsePurposes` are set
 * aside. A field in a holder (K:13-16, 34-37) is matched at its leaf (`toLeafScheme`).
 */
const v1Placements = {
  request: /^next_cursor_param:[^.,]+(,previous_cursor_param:[^.,]+)?$/,
  response: /^items:[^.,]+,next_cursor_field:[^.,]+$/,
} as const;

/**
 * The top-level response fields a v1 next-cursor page may hold beside K's form: `has_next_page`,
 * checked as L checks it (L:pagination.go:46@008aeaf, composed, v4 §2.3, PG-7, UNCONFIRMED, U-30), and
 * a previous cursor, declared and never read (SL:pagination.go:1125@ae48daa2).
 */
const v1OptionalResponsePurposes: readonly string[] = ['has_next_page', 'previous_cursor_field'];

/**
 * Lists what a v2 page of any kind but `offset` lacks of the pinned pages: a `cursor_id` page
 * checks `has_next_page` (OG:packages/pagination/pagination.go:119-157@a157b3db, PG-8). A cursor
 * page's `has_next_page` is optional: A's pages check it (A:52@80df704), GG's `CursorPageWaap` has
 * none (GG:packages/pagination/pagination.go:24-77@b5bb6af9; MG:21-52@92cc7230). A previous
 * cursor field or parameter alone is declared and never sent: Go pages forward only (PG-2).
 *
 * @param scheme - a scheme that is not `offset`.
 * @returns the problems; empty when the fields fit.
 */
export const listCursorFieldProblems = (scheme: IPaginationSchemeModel): string[] =>
  scheme.kind === PaginationKind.cursorId &&
  findPagePurpose(scheme.responseProperties, 'has_next_page') === undefined
    ? ['no has_next_page field']
    : [];

/**
 * The verbs that carry a request body, the only ones a body cursor is written on: SL pages `POST`
 * (SL:pagination.go:739-744@ae48daa2); `PUT` and `PATCH` send a JSON body the same way. A GET or
 * DELETE sends none, so its edited body would be dropped and the same page asked for again.
 */
const bodyCursorVerbs: readonly HttpMethod[] = [HttpMethod.post, HttpMethod.put, HttpMethod.patch];

/**
 * Whether a paged method's verb is written. A scheme that sends its cursor in the body is written on
 * a verb with a body (`bodyCursorVerbs`). Any other scheme is written on GET, and on a POST whose
 * body is JSON or empty (M18 task 1379): MG pages a POST whose `limit` and
 * `next_page` sit in the query beside a JSON body (MG:v1contractproduct.go:86-101, 801-828@92cc7230,
 * v2). Every next page is a clone of the first request (`Clone` keeps the body, ruling R33), so the
 * body is sent again with each page's parameters. On v1, SL pages a POST with its cursor in the
 * body in the same method form (SL:run.go:111-126@ae48daa2); no pinned v1 SDK pages a POST with its
 * page in the query, so that composition is UNCONFIRMED on v1 (U-36). MG's paged POST is a cursor
 * page: no pin pairs a `page_number` page with a POST, so that composition is UNCONFIRMED on v2 as
 * well (U-37).
 *
 * @param method - the paged method.
 * @param scheme - its scheme, when configured.
 * @returns whether the verb is written.
 */
export const isWrittenPageVerb = (
  method: IMethodModel,
  scheme: IPaginationSchemeModel | undefined,
): boolean => {
  if (scheme?.paramLocation === ParameterLocation.body) {
    return bodyCursorVerbs.includes(method.httpMethod);
  }
  const isJsonOrNoBody =
    method.requestEncoding === null || method.requestEncoding === RequestEncoding.json;
  return (
    method.httpMethod === HttpMethod.get ||
    (method.httpMethod === HttpMethod.post && isJsonOrNoBody)
  );
};

/**
 * Names the verbs a refused paged method's `pageVerb` refusal speaks of (`isWrittenPageVerb`).
 *
 * @param scheme - its scheme, when configured.
 * @returns the phrase, after "pagination on".
 */
export const describeRefusedPageVerb = (scheme: IPaginationSchemeModel | undefined): string =>
  scheme?.paramLocation === ParameterLocation.body
    ? 'a body cursor on a verb other than POST, PUT or PATCH'
    : 'a verb other than GET, or a POST whose body is not JSON';

/**
 * Lists a v2 cursor page's fields whose purpose or type no pin shows: items an array, cursors
 * strings, `has_next_page` a boolean (A:pagination.go:21-350@80df704; OG:119-157@a157b3db), and
 * every cursor parameter a string. A field no page reads (`isUnreadPageField`, task 1378) is set
 * aside before this check (`toLeafScheme`).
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
    .filter(({ paginationPurpose }) => cursorParamPattern.test(paginationPurpose ?? ''))
    .filter(({ type }) => toPrimitiveType(type) !== 'string')
    .map(({ wireName }) => `cursor parameter ${wireName} that is not a string`);
  return [...responseProblems, ...requestProblems];
};

/**
 * Whether a `cursor` scheme is a v1 next-cursor page (K:pagination.go:13-133, 255-354@4b86a0d): a
 * top-level next-cursor parameter, and the items with a next cursor; optionally `has_next_page`
 * and a previous cursor field and parameter (`v1OptionalResponsePurposes`).
 *
 * @param scheme - a scheme, its nested fields read at their leaf (`toLeafScheme`).
 * @returns whether v1 writes it as K does.
 */
export const isV1CursorPage = (scheme: IPaginationSchemeModel): boolean => {
  const response = toPagePlacement(
    scheme.responseProperties.filter(
      ({ path, paginationPurpose }) =>
        path.length > 1 || !v1OptionalResponsePurposes.includes(paginationPurpose ?? ''),
    ),
  );
  return (
    scheme.kind === PaginationKind.cursor &&
    v1Placements.request.test(toPagePlacement(scheme.requestProperties)) &&
    v1Placements.response.test(response)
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
      : { value: toPageValue(field, toName), paramName: param.wireName };
  };
  const next = toCursor('next_cursor_field', 'next_cursor_param');
  return next === null
    ? null
    : {
        kind: PaginationKind.cursor,
        next,
        previous: toCursor('previous_cursor_field', 'previous_cursor_param'),
        hasPreviousField:
          findPagePurpose(scheme.responseProperties, 'previous_cursor_field') !== undefined,
        isBodyLocated: scheme.paramLocation === ParameterLocation.body,
      };
};

/**
 * Whether a cursor page's `GetNextPage` opens with the empty-page stop: never under
 * `continue_on_empty_items` (MG:45-49@92cc7230, PG-3); always on v2 (A:48-50@80df704); on v1 when
 * it checks `has_next_page` (L:42-46@008aeaf) or holds a previous cursor field (SL:1154-1156@ae48daa2).
 *
 * @param page - the page.
 * @param navigation - its cursors.
 * @param surface - the surface written.
 * @returns whether the page stops on an empty page.
 */
const isEmptyPageStopped = (
  page: IGoPageScheme,
  navigation: IGoCursorNavigation,
  surface: GoSurface,
): boolean =>
  !page.continuesOnEmptyItems &&
  (surface === GoSurface.v2 || page.hasNextFieldName !== null || navigation.hasPreviousField);

/**
 * A cursor page's `GetNextPage` lines before its request. Under `continue_on_empty_items` no page
 * stops on an empty page (MG:45-49@92cc7230; TG:38-42@d2cad611, PG-3), and a `has_next_page` stop
 * opens the body: no pin shows the two together (MG and TG have no `has_next_page`), so that
 * combination is UNCONFIRMED, U-49; otherwise v2 stops on one first
 * (A:48-50@80df704; GG:48-50@b5bb6af9); v1 does too when it checks `has_next_page`
 * (L:pagination.go:42-46@008aeaf) or holds a previous cursor field (SL:pagination.go:1154-1156@ae48daa2),
 * and K's page with neither does not (K:61-66@4b86a0d). Then
 * a present, false `has_next_page` stops (A:52-54; on v1 L:46@008aeaf, composed with K's lines,
 * UNCONFIRMED, PG-7, U-30). A forward-only page reads the next cursor, stops when it is empty and sends
 * it (A:165-181, 271-287@80df704; GG:51-58; K:61-67@4b86a0d); a v2 page with a previous cursor
 * sends the previous one when the request already carried its parameter, else the next one
 * (A:55-75). v1 pages forward only: its previous cursor is never sent (SL:1123-1162, PG-2). A
 * body-located cursor is set with `option.WithJSONSet` (SL:739-744; on v2 UNCONFIRMED, PG-4, U-35).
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
  const { hasNextFieldName } = page;
  const optionName = navigation.isBodyLocated ? 'WithJSONSet' : 'WithQuery';
  const emptyPageStopLines = isEmptyPageStopped(page, navigation, surface)
    ? toEmptyPageStopLines(page.itemsFieldName)
    : [];
  const openingLines = [
    ...emptyPageStopLines,
    ...(hasNextFieldName === null
      ? []
      : toHasNextStopLines(hasNextFieldName, surface, emptyPageStopLines.length > 0)),
  ];
  const { next } = navigation;
  const previous = surface === GoSurface.v2 ? navigation.previous : null;
  if (previous === null) {
    return [
      ...openingLines,
      `\tnext := ${next.value}`,
      '\tif len(next) == 0 {',
      '\t\treturn nil, nil',
      '\t}',
      '\tcfg := r.cfg.Clone(r.cfg.Context)',
      ...toApplyCursorLines(next.paramName, 'next', '\t', optionName),
    ];
  }
  const sendLines = (cursor: IGoPageCursor): string[] => [
    `\t\tnext := ${cursor.value}`,
    '\t\tif next == "" {',
    '\t\t\treturn nil, nil',
    '\t\t}',
    ...toApplyCursorLines(cursor.paramName, 'next', '\t\t', optionName),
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
