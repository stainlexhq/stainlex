import {
  type IPaginationPropertyModel,
  type IPaginationSchemeModel,
  PaginationKind,
  ParameterLocation,
  PrimitiveKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import type { IGoPageHeaderInteger } from '../interfaces/i-go-page-scheme.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';

/**
 * Finds a scheme's field of one pagination purpose.
 *
 * @param properties - the scheme's request or response properties.
 * @param purpose - the purpose, for example `next_cursor_field`.
 * @returns the field, or `undefined` when the scheme has none.
 */
export const findPagePurpose = (
  properties: readonly IPaginationPropertyModel[],
  purpose: string,
): IPaginationPropertyModel | undefined =>
  properties.find(({ paginationPurpose }) => paginationPurpose === purpose);

/** The primitives a field of no purpose may have: Go's `string`, `int64` and `bool`. */
const unreadPagePrimitives: readonly PrimitiveKind[] = [
  PrimitiveKind.string,
  PrimitiveKind.integer,
  PrimitiveKind.boolean,
];

/**
 * Whether a response field is one a page declares as a plain field and never reads: no purpose,
 * not per item, not read from a header, and a plain primitive (a string, integer or boolean, not
 * nullable; a config field is typed from its `type` alone). v2 declares it as OG's `Page` declares
 * `Object` (OG:packages/pagination/pagination.go:22-34@a157b3db), v1 as CG's
 * `CursorPaginationResultInfo` declares `Count` and `PerPage`
 * (CG:packages/pagination/pagination.go:312-327@08b721e2), at the top level or in a holder (task
 * 1378). No pin shows a `number` or a nullable one.
 *
 * @param property - a response field.
 * @returns whether the page declares it and never reads it.
 */
export const isUnreadPageField = ({
  paginationPurpose,
  isItemField,
  fromHeader,
  type,
}: IPaginationPropertyModel): boolean =>
  paginationPurpose === null &&
  !isItemField &&
  fromHeader === null &&
  type.kind === TypeReferenceKind.primitive &&
  unreadPagePrimitives.includes(type.primitive) &&
  !type.isNullable;

/** The purposes no pin or analogy reads from a header: the items and `has_next_page`. */
const unreadHeaderPurposes: readonly string[] = ['items', 'has_next_page'];

/**
 * Whether a field is a next URL read from the RFC 8288 `Link` header, whose `rel="next"` target
 * `GetNextPage` takes, by analogy with TypeScript (no Go pin reads `Link`, PG-1, UNCONFIRMED, U-28).
 *
 * @param property - a response field.
 * @returns whether it is the `Link` header's next URL.
 */
export const isLinkHeaderUrl = ({
  fromHeader,
  paginationPurpose,
}: IPaginationPropertyModel): boolean =>
  paginationPurpose === 'cursor_url_field' && fromHeader?.toLowerCase() === 'link';

/**
 * Whether a response field is an integer read from a header, parsed with `strconv.ParseInt`
 * (UNCONFIRMED: no pin reads an integer header, v4 §2.2, §2.3, U-33).
 *
 * @param property - a response field.
 * @returns whether it is an integer header field.
 */
export const isIntegerHeader = ({ fromHeader, type }: IPaginationPropertyModel): boolean =>
  fromHeader !== null &&
  type.kind === TypeReferenceKind.primitive &&
  type.primitive === PrimitiveKind.integer;

/**
 * Whether a field read from a header is one Go writes: a top-level string or integer of a purpose
 * a pin reads from a header (TG:pagination.go:38@d2cad611, v1; RG:44@766e3fdc, v2, corroboration
 * only, PG-9), not the items or `has_next_page`; a next URL only from `Link` (`isLinkHeaderUrl`).
 *
 * @param property - a field with `from_header`.
 * @returns whether Go writes it.
 */
export const isWrittenHeaderField = (property: IPaginationPropertyModel): boolean => {
  const { path, type, paginationPurpose } = property;
  const isString =
    type.kind === TypeReferenceKind.primitive && type.primitive === PrimitiveKind.string;
  return (
    path.length === 1 &&
    !unreadHeaderPurposes.includes(paginationPurpose ?? '') &&
    (paginationPurpose !== 'cursor_url_field' || isLinkHeaderUrl(property)) &&
    (isString || isIntegerHeader(property))
  );
};

/**
 * Lists a scheme's header and top-level-array fields Go does not write: a header field
 * `isWrittenHeaderField` refuses, and a top-level array that is not the items (GG:756-757@b5bb6af9;
 * TG:13-14@d2cad611).
 *
 * @param scheme - a scheme.
 * @returns the problems, one per field.
 */
export const listHeaderAndArrayProblems = (scheme: IPaginationSchemeModel): string[] =>
  [...scheme.requestProperties, ...scheme.responseProperties]
    .filter(
      (property) =>
        (property.fromHeader !== null && !isWrittenHeaderField(property)) ||
        (property.isTopLevelArray && property.paginationPurpose !== 'items'),
    )
    .map(
      ({ wireName }) =>
        `field ${wireName} read from a header or a top-level array Go does not write`,
    );

/**
 * The local an integer header field is parsed into at the top of `GetNextPage`, for example
 * `headerTotal` (UNCONFIRMED, U-33).
 *
 * @param property - an integer header field.
 * @param toName - names one wire segment as an exported Go field.
 * @returns the local's name.
 */
const toHeaderLocalName = (
  property: IPaginationPropertyModel,
  toName: (wireName: string) => string,
): string => `header${toName(property.wireName)}`;

/**
 * A field's value as a Go expression in `GetNextPage`: the page's field by its path, for example
 * `r.PageInfo.After` (K:pagination.go:61@4b86a0d); a string header read from the response,
 * `r.res.Header.Get("X-After-Cursor")` (TG:pagination.go:38@d2cad611); an integer header's parsed
 * local (`toHeaderIntegers`, UNCONFIRMED, U-33).
 *
 * @param property - a response field.
 * @param toName - names one wire segment as an exported Go field.
 * @returns the expression.
 */
export const toPageValue = (
  property: IPaginationPropertyModel,
  toName: (wireName: string) => string,
): string => {
  if (property.fromHeader === null) {
    return `r.${property.path.map(toName).join('.')}`;
  }
  return isIntegerHeader(property)
    ? toHeaderLocalName(property, toName)
    : `r.res.Header.Get(${toGoStringLiteral(property.fromHeader)})`;
};

/**
 * The integer purposes each kind's page reads or sends, each with the words its refusal names the
 * field by, in the order the refusals name them: an offset page's total, start and offset
 * parameter, a `page_number` page's page parameter, current page and total. No other kind has an
 * integer. The one list both the kinds' integer checks and the integer header locals
 * (`toHeaderIntegers`) read (reviews of task 1397, m-3 and r1 m-5).
 */
export const goPageIntegerPurposes: ReadonlyMap<
  PaginationKind,
  ReadonlyMap<string, string>
> = new Map([
  [
    PaginationKind.offset,
    new Map([
      ['offset_total_count_field', 'total field'],
      ['offset_count_start_field', 'start field'],
      ['offset_count_param', 'offset parameter'],
    ]),
  ],
  [
    PaginationKind.pageNumber,
    new Map([
      ['page_number_param', 'field'],
      ['current_page_number_field', 'field'],
      ['total_page_count_field', 'field'],
    ]),
  ],
]);

/**
 * The integer header fields of a scheme that its kind's `GetNextPage` reads, each with the local
 * it is parsed into: a local no line reads would fail `go build` ("declared and not used").
 *
 * @param scheme - a scheme.
 * @param toName - names one wire segment as an exported Go field.
 * @returns the header integers, in config order.
 */
export const toHeaderIntegers = (
  scheme: IPaginationSchemeModel,
  toName: (wireName: string) => string,
): IGoPageHeaderInteger[] =>
  scheme.responseProperties
    .filter(
      (property) =>
        isIntegerHeader(property) &&
        goPageIntegerPurposes.get(scheme.kind)?.has(property.paginationPurpose ?? '') === true,
    )
    .map((property) => ({
      localName: toHeaderLocalName(property, toName),
      headerName: property.fromHeader ?? '',
    }));

/**
 * A scheme's fields as `<purpose>:<path>`, sorted and joined by commas, a field with no purpose
 * as `holder`, for matching against a pinned form's placements.
 *
 * @param properties - the scheme's request or response properties.
 * @returns the placement.
 */
export const toPagePlacement = (properties: readonly IPaginationPropertyModel[]): string =>
  properties
    .map(({ path, paginationPurpose }) => `${paginationPurpose ?? 'holder'}:${path.join('.')}`)
    .sort()
    .join(',');

/**
 * Whether a pagination property is a top-level `integer` with no `format`, as every pinned offset
 * and page number is (GG:pagination.go:152@b5bb6af9; XG:65@f400f98a).
 *
 * @param property - a request or response field.
 * @returns whether it is a plain top-level integer.
 */
export const isPlainInteger = ({ type, path }: IPaginationPropertyModel): boolean =>
  path.length === 1 &&
  type.kind === TypeReferenceKind.primitive &&
  type.primitive === PrimitiveKind.integer &&
  type.format === null;

/**
 * Lists what a scheme's location and `continue_on_empty_items` ask that Go does not write, the same
 * on both surfaces. A forward-only `cursor` page may send its cursor in the JSON body
 * (SL:pagination.go:739-744@ae48daa2, v1; on v2 UNCONFIRMED, PG-4, U-35) and may page past empty pages
 * (MG:91-115@92cc7230, v2; TG:82-102@d2cad611, v1; the key UNCONFIRMED, PG-3, U-34); no pin shows either
 * on another kind or a body-located previous cursor.
 *
 * @param scheme - a scheme.
 * @returns the problems; empty when both are written.
 */
export const listLocationAndContinueProblems = (scheme: IPaginationSchemeModel): string[] => {
  const isCursor = scheme.kind === PaginationKind.cursor;
  const isForwardOnly =
    findPagePurpose(scheme.requestProperties, 'previous_cursor_param') === undefined;
  return [
    ...(scheme.paramLocation === ParameterLocation.query || (isCursor && isForwardOnly)
      ? []
      : ['next-page parameters sent in the body']),
    ...(scheme.continuesOnEmptyItems && !isCursor ? ['continue_on_empty_items'] : []),
  ];
};
