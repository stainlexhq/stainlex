import {
  type IPaginationPropertyModel,
  type IPaginationSchemeModel,
  PaginationKind,
  PrimitiveKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import type { IGoOffsetNavigation, IGoPageScheme } from '../interfaces/i-go-page-scheme.js';
import { findPagePurpose } from './go-page-field.constant.js';
import { toEmptyPageStopLines } from './go-page-lines.constant.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';

/** The response purposes an offset page reads: its items and the stated total. */
const offsetResponsePurposes: readonly string[] = ['items', 'offset_total_count_field'];

/** Whether a pagination property is a top-level `integer` with no `format`. */
const isPlainInteger = ({ type, path }: IPaginationPropertyModel): boolean =>
  path.length === 1 &&
  type.kind === TypeReferenceKind.primitive &&
  type.primitive === PrimitiveKind.integer &&
  type.format === null;

/**
 * Lists what an `offset` scheme has beyond the one page a Stainless Go SDK shows, gcore-go's
 * `OffsetPage` (GG:packages/pagination/pagination.go:124-186@b5bb6af9, v2): the items, a total
 * the next offset is checked against, and an integer offset parameter, all top level. Stainless's
 * config for GG is not pinned, so which purposes its `Results` and `Count` carry is read from F13's
 * offset rules, not seen (UNCONFIRMED). Refused, as no pin shows them: an offset page with no total
 * (F13 then pages until an empty page), `offset_count_start_field`, `has_next_page` or any other
 * response field, a request field of another purpose, and a total or offset that is not a plain
 * integer. Location, header, nested and `continue_on_empty_items` checks are the caller's.
 *
 * @param scheme - an `offset` scheme.
 * @returns the problems; empty when the page is written.
 */
export const listOffsetPageProblems = (scheme: IPaginationSchemeModel): string[] => {
  const purposeOf = ({ paginationPurpose }: IPaginationPropertyModel): string =>
    paginationPurpose ?? 'none';
  const total = scheme.responseProperties.find(
    ({ paginationPurpose }) => paginationPurpose === 'offset_total_count_field',
  );
  const param = scheme.requestProperties.find(
    ({ paginationPurpose }) => paginationPurpose === 'offset_count_param',
  );
  const responseProblems = scheme.responseProperties
    .filter((property) => !offsetResponsePurposes.includes(purposeOf(property)))
    .map((property) => `field ${property.wireName} of purpose ${purposeOf(property)}`);
  const requestProblems = scheme.requestProperties
    .filter(({ paginationPurpose }) => ![null, 'offset_count_param'].includes(paginationPurpose))
    .map((property) => `request field ${property.wireName} of purpose ${purposeOf(property)}`);
  return [
    ...(total === undefined ? ['an offset page with no offset_total_count_field'] : []),
    ...(total === undefined || isPlainInteger(total)
      ? []
      : [`total field ${total.wireName} that is not an integer`]),
    ...(param === undefined || isPlainInteger(param)
      ? []
      : [`offset parameter ${param.wireName} that is not an integer`]),
    ...responseProblems,
    ...requestProblems,
  ];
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
 * An offset page's navigation: its offset parameter and the field of its total.
 *
 * @param scheme - an `offset` scheme.
 * @param toName - names one wire segment as an exported Go field.
 * @returns the navigation, or `null` when the parameter or the total is missing.
 */
export const toOffsetNavigation = (
  scheme: IPaginationSchemeModel,
  toName: (wireName: string) => string,
): IGoOffsetNavigation | null => {
  const param = findPagePurpose(scheme.requestProperties, 'offset_count_param');
  const total = findPagePurpose(scheme.responseProperties, 'offset_total_count_field');
  return param === undefined || total === undefined
    ? null
    : {
        kind: PaginationKind.offset,
        paramName: param.wireName,
        totalFieldName: toName(total.wireName),
      };
};

/**
 * The lines of an offset page's `GetNextPage` before its request: stop on an empty page
 * (GG:pagination.go:142-144@b5bb6af9), then read the request's offset (`0` when absent or not a number), add the items received, and send the sum as the offset
 * parameter while it is below the total and not `0`, else stop (GG:pagination.go:148-167@b5bb6af9;
 * F13 offset rules). Seen on v2; on v1, where no pin shows an offset page, the same lines are
 * UNCONFIRMED (task 1336, U-3).
 *
 * @param page - the page.
 * @param offset - the offset parameter and the total field.
 * @returns the lines, tab-indented, ending before the request.
 */
export const toOffsetNextPageLines = (
  page: IGoPageScheme,
  offset: IGoOffsetNavigation,
): string[] => {
  const param = toGoStringLiteral(offset.paramName);
  const itemsFieldName = page.itemsFieldName;
  return [
    ...toEmptyPageStopLines(itemsFieldName),
    '\tcfg := r.cfg.Clone(r.cfg.Context)',
    '',
    '\tq := cfg.Request.URL.Query()',
    `\toffset, err := strconv.ParseInt(q.Get(${param}), 10, 64)`,
    '\tif err != nil {',
    '\t\toffset = 0',
    '\t}',
    `\tlength := int64(len(r.${itemsFieldName}))`,
    '\tnext := offset + length',
    '',
    `\tif next < r.${offset.totalFieldName} && next != 0 {`,
    `\t\terr = cfg.Apply(option.WithQuery(${param}, strconv.FormatInt(next, 10)))`,
    '\t\tif err != nil {',
    '\t\t\treturn nil, err',
    '\t\t}',
    '\t} else {',
    '\t\treturn nil, nil',
    '\t}',
  ];
};
