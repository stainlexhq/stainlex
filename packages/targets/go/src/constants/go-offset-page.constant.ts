import {
  type IPaginationPropertyModel,
  type IPaginationSchemeModel,
  PaginationKind,
} from '@stainlex/sdk-model';

import type { IGoOffsetNavigation, IGoPageScheme } from '../interfaces/i-go-page-scheme.js';
import {
  findPagePurpose,
  goPageIntegerPurposes,
  isPlainInteger,
  toPageValue,
} from './go-page-field.constant.js';
import { toEmptyPageStopLines } from './go-page-lines.constant.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';

/** The response purposes an offset page reads: its items, the stated total and its own offset. */
const offsetResponsePurposes: readonly string[] = [
  'items',
  'offset_total_count_field',
  'offset_count_start_field',
];

/** The words a refusal names each integer field of an offset page by (`goPageIntegerPurposes`). */
const offsetIntegerLabels: ReadonlyMap<string, string> = new Map([
  ['offset_total_count_field', 'total field'],
  ['offset_count_start_field', 'start field'],
  ['offset_count_param', 'offset parameter'],
]);

/**
 * Lists what an `offset` scheme has beyond the pinned offset pages: GG's `OffsetPage` with a
 * total (GG:packages/pagination/pagination.go:124-186@b5bb6af9, v2), GG's `OffsetPageCDN` and SL's
 * with none (GG:854-900; SL:packages/pagination/pagination.go:14-60@ae48daa2, v1), and FG's, whose
 * page states its own offset (FG:packages/pagination/pagination.go:211-255@088c68e8, v1; on v2
 * UNCONFIRMED, PG-7, U-32). Which config purposes produced the pinned fields is read from F13's
 * offset rules, not seen (UNCONFIRMED). Refused, as no pin shows them: `has_next_page` or any other
 * response field, a request field of another purpose, and a total, start or offset that is not a
 * plain top-level integer. Location, header, nested and `continue_on_empty_items` checks are the
 * caller's.
 *
 * @param scheme - an `offset` scheme.
 * @returns the problems; empty when the page is written.
 */
export const listOffsetPageProblems = (scheme: IPaginationSchemeModel): string[] => {
  const purposeOf = ({ paginationPurpose }: IPaginationPropertyModel): string =>
    paginationPurpose ?? 'none';
  const integerPurposes = goPageIntegerPurposes.get(PaginationKind.offset) ?? [];
  const integerProblems = integerPurposes.flatMap((purpose) => {
    const property =
      findPagePurpose(scheme.responseProperties, purpose) ??
      findPagePurpose(scheme.requestProperties, purpose);
    return property === undefined || isPlainInteger(property)
      ? []
      : [`${offsetIntegerLabels.get(purpose) ?? ''} ${property.wireName} that is not an integer`];
  });
  const responseProblems = scheme.responseProperties
    .filter((property) => !offsetResponsePurposes.includes(purposeOf(property)))
    .map((property) => `field ${property.wireName} of purpose ${purposeOf(property)}`);
  const requestProblems = scheme.requestProperties
    .filter(({ paginationPurpose }) => ![null, 'offset_count_param'].includes(paginationPurpose))
    .map((property) => `request field ${property.wireName} of purpose ${purposeOf(property)}`);
  return [...integerProblems, ...responseProblems, ...requestProblems];
};

/**
 * Whether v1 writes an offset scheme (task 1336): every field top level, and nothing
 * `listOffsetPageProblems` refuses. Location, header and `continue_on_empty_items` are
 * `V1PaginationSchemeService`'s plain-scheme check.
 *
 * @param scheme - a configured scheme.
 * @returns whether it is an offset page v1 writes.
 */
export const isWrittenOffsetPage = (scheme: IPaginationSchemeModel): boolean =>
  scheme.kind === PaginationKind.offset &&
  [...scheme.requestProperties, ...scheme.responseProperties].every(
    ({ path }) => path.length === 1,
  ) &&
  listOffsetPageProblems(scheme).length === 0;

/**
 * An offset page's navigation: its offset parameter, and the fields of its total and its own
 * offset when the scheme has them.
 *
 * @param scheme - an `offset` scheme.
 * @param toName - names one wire segment as an exported Go field.
 * @returns the navigation, or `null` when the offset parameter is missing.
 */
export const toOffsetNavigation = (
  scheme: IPaginationSchemeModel,
  toName: (wireName: string) => string,
): IGoOffsetNavigation | null => {
  const param = findPagePurpose(scheme.requestProperties, 'offset_count_param');
  const total = findPagePurpose(scheme.responseProperties, 'offset_total_count_field');
  const start = findPagePurpose(scheme.responseProperties, 'offset_count_start_field');
  return param === undefined
    ? null
    : {
        kind: PaginationKind.offset,
        paramName: param.wireName,
        totalValue: total === undefined ? null : toPageValue(total, toName),
        startValue: start === undefined ? null : toPageValue(start, toName),
      };
};

/**
 * The lines of an offset page's `GetNextPage` before its request: stop on an empty page
 * (GG:pagination.go:142-144@b5bb6af9); read the page's offset, from its start field
 * (FG:packages/pagination/pagination.go:244@088c68e8) or else from the request (`0` when absent or
 * not a number, GG:150-155); add the items received; and send the sum as the offset parameter
 * while it is below the total and not `0` (GG:158-167), or, with no total, while the page held
 * items and the sum is not `0` (GG:888-897; SL:pagination.go:48-57@ae48daa2), else stop. Seen on
 * v2 but the start field (PG-7, UNCONFIRMED, U-32); on v1 seen but the request's offset with a
 * total, composed from SL's request offset and FG's total stop (U-3).
 *
 * @param page - the page.
 * @param offset - the offset parameter and the total and start fields.
 * @returns the lines, tab-indented, ending before the request.
 */
export const toOffsetNextPageLines = (
  page: IGoPageScheme,
  offset: IGoOffsetNavigation,
): string[] => {
  const param = toGoStringLiteral(offset.paramName);
  const itemsFieldName = page.itemsFieldName;
  const offsetLines =
    offset.startValue === null
      ? [
          '\tq := cfg.Request.URL.Query()',
          `\toffset, err := strconv.ParseInt(q.Get(${param}), 10, 64)`,
          '\tif err != nil {',
          '\t\toffset = 0',
          '\t}',
        ]
      : [`\toffset := ${offset.startValue}`];
  const condition =
    offset.totalValue === null
      ? 'length > 0 && next != 0'
      : `next < ${offset.totalValue} && next != 0`;
  return [
    ...toEmptyPageStopLines(itemsFieldName),
    '\tcfg := r.cfg.Clone(r.cfg.Context)',
    '',
    ...offsetLines,
    `\tlength := int64(len(r.${itemsFieldName}))`,
    '\tnext := offset + length',
    '',
    `\tif ${condition} {`,
    `\t\terr = cfg.Apply(option.WithQuery(${param}, strconv.FormatInt(next, 10)))`,
    '\t\tif err != nil {',
    '\t\t\treturn nil, err',
    '\t\t}',
    '\t} else {',
    '\t\treturn nil, nil',
    '\t}',
  ];
};
