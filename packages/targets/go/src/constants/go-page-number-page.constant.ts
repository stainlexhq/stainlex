import {
  type IPaginationPropertyModel,
  type IPaginationSchemeModel,
  PaginationKind,
} from '@stainlex/sdk-model';

import type { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoPageNumberNavigation, IGoPageScheme } from '../interfaces/i-go-page-scheme.js';
import {
  findPagePurpose,
  goPageIntegerPurposes,
  isPlainInteger,
  toPageValue,
} from './go-page-field.constant.js';
import { toEmptyPageStopLines, toHasNextStopLines } from './go-page-lines.constant.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';

/** The response purposes a `page_number` page reads. */
const pageNumberResponsePurposes: readonly string[] = [
  'items',
  'has_next_page',
  'current_page_number_field',
  'total_page_count_field',
];

/** The request purposes a `page_number` page sends or leaves to the caller. */
const pageNumberRequestPurposes: ReadonlyArray<string | null> = [
  null,
  'page_number_param',
  'max_per_page',
];

/**
 * Lists what a `page_number` scheme has beyond the pinned pages: a response field of another
 * purpose, a request field of another purpose, or a page parameter, current page or total that is
 * not a plain top-level integer. A field no page reads (`isUnreadPageField`, task 1378) is set
 * aside before this check (`toLeafScheme`). Location, header, nested and `continue_on_empty_items`
 * checks are the caller's.
 *
 * @param scheme - a `page_number` scheme.
 * @returns the problems; empty when the page is written.
 */
export const listPageNumberPageProblems = (scheme: IPaginationSchemeModel): string[] => {
  const purposeOf = ({ paginationPurpose }: IPaginationPropertyModel): string =>
    paginationPurpose ?? 'none';
  const integerFields = [...(goPageIntegerPurposes.get(PaginationKind.pageNumber)?.keys() ?? [])]
    .map(
      (purpose) =>
        findPagePurpose(scheme.requestProperties, purpose) ??
        findPagePurpose(scheme.responseProperties, purpose),
    )
    .filter((property) => property !== undefined && !isPlainInteger(property));
  return [
    ...scheme.responseProperties
      .filter((property) => !pageNumberResponsePurposes.includes(purposeOf(property)))
      .map((property) => `field ${property.wireName} of purpose ${purposeOf(property)}`),
    ...scheme.requestProperties
      .filter(({ paginationPurpose }) => !pageNumberRequestPurposes.includes(paginationPurpose))
      .map((property) => `request field ${property.wireName} of purpose ${purposeOf(property)}`),
    ...integerFields.map((property) => `field ${property?.wireName ?? ''} that is not an integer`),
  ];
};

/**
 * Whether v1 writes a `page_number` scheme: every field top level and nothing
 * `listPageNumberPageProblems` refuses (DG:packages/pagination/pagination.go:16-54@9734396e; with
 * page fields, XG's v2 lines in the v1 shape, PG-7, UNCONFIRMED, U-31).
 *
 * @param scheme - a scheme.
 * @returns whether it is a `page_number` page v1 writes.
 */
export const isV1PageNumberPage = (scheme: IPaginationSchemeModel): boolean =>
  scheme.kind === PaginationKind.pageNumber &&
  [...scheme.requestProperties, ...scheme.responseProperties].every(
    ({ path }) => path.length === 1,
  ) &&
  listPageNumberPageProblems(scheme).length === 0;

/**
 * A `page_number` page's navigation: the page parameter, and the current page and total fields
 * when the scheme has them.
 *
 * @param scheme - a `page_number` scheme.
 * @param toName - names one wire segment as an exported Go field.
 * @returns the navigation, or `null` when the page parameter is missing.
 */
export const toPageNumberNavigation = (
  scheme: IPaginationSchemeModel,
  toName: (wireName: string) => string,
): IGoPageNumberNavigation | null => {
  const param = findPagePurpose(scheme.requestProperties, 'page_number_param');
  const current = findPagePurpose(scheme.responseProperties, 'current_page_number_field');
  const total = findPagePurpose(scheme.responseProperties, 'total_page_count_field');
  return param === undefined
    ? null
    : {
        kind: PaginationKind.pageNumber,
        paramName: param.wireName,
        currentPageValue: current === undefined ? null : toPageValue(current, toName),
        totalValue: total === undefined ? null : toPageValue(total, toName),
      };
};

/**
 * A `page_number` page's `GetNextPage` lines before its request. It stops on an empty page and on
 * a present, false `has_next_page` (no pin shows it on this kind: A's and L's stop composed,
 * A:52@80df704, L:46@008aeaf, UNCONFIRMED, U-46); reads the current page from its field (XG:65@f400f98a) or
 * else from the request's page parameter, `1` when absent or not a number
 * (GG:packages/pagination/pagination.go:584-588@b5bb6af9; DG:44-48@9734396e); stops when a stated
 * total is reached (XG:66-68, 413-415); and sets the parameter to the next page on a clone of the
 * request (GG:589-592; XG:69-72). Seen on v2; on v1 seen without page fields (DG), with them
 * UNCONFIRMED (PG-7, U-31).
 *
 * @param page - the page.
 * @param navigation - its parameter and fields.
 * @param surface - the surface written.
 * @returns the lines, tab-indented.
 */
export const toPageNumberNextPageLines = (
  page: IGoPageScheme,
  navigation: IGoPageNumberNavigation,
  surface: GoSurface,
): string[] => {
  const param = toGoStringLiteral(navigation.paramName);
  const { currentPageValue, totalValue } = navigation;
  const currentPageLines =
    currentPageValue === null
      ? [
          '\tu := r.cfg.Request.URL',
          `\tcurrentPage, err := strconv.ParseInt(u.Query().Get(${param}), 10, 64)`,
          '\tif err != nil {',
          '\t\tcurrentPage = 1',
          '\t}',
        ]
      : [`\tcurrentPage := ${currentPageValue}`];
  const totalLines =
    totalValue === null
      ? []
      : [`\tif ${totalValue} > 0 && currentPage >= ${totalValue} {`, '\t\treturn nil, nil', '\t}'];
  return [
    ...toEmptyPageStopLines(page.itemsFieldName),
    ...(page.hasNextFieldName === null
      ? []
      : toHasNextStopLines(page.hasNextFieldName, surface, true)),
    ...currentPageLines,
    ...totalLines,
    '\tcfg := r.cfg.Clone(context.Background())',
    '\tquery := cfg.Request.URL.Query()',
    `\tquery.Set(${param}, fmt.Sprintf("%d", currentPage+1))`,
    '\tcfg.Request.URL.RawQuery = query.Encode()',
  ];
};
