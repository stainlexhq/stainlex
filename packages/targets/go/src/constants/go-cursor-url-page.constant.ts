import { type IPaginationSchemeModel, PaginationKind } from '@stainlex/sdk-model';

import type { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoCursorUrlNavigation, IGoPageScheme } from '../interfaces/i-go-page-scheme.js';
import {
  findPagePurpose,
  isLinkHeaderUrl,
  toPagePlacement,
  toPageValue,
} from './go-page-field.constant.js';
import { toEmptyPageStopLines, toHasNextStopLines } from './go-page-lines.constant.js';

/**
 * The placements of a v1 `cursor_url` page, matched against `toPagePlacement`: no request field
 * with a purpose, and the top-level items and next URL, with an optional `has_next_page`.
 */
const v1Placements = {
  request: /^$/,
  response: /^cursor_url_field:[^.,]+(,has_next_page:[^.,]+)?,items:[^.,]+$/,
} as const;

/**
 * Whether a scheme is a `cursor_url` page v1 writes: SG's v2 lines in L's v1 page shape
 * (SG:packages/pagination/pagination.go:22-75@16d4fcb9; no v1 pin shows the kind, v4 §2.3, PG-7,
 * UNCONFIRMED, U-29).
 *
 * @param scheme - a scheme.
 * @returns whether v1 writes it.
 */
export const isV1CursorUrlPage = (scheme: IPaginationSchemeModel): boolean =>
  scheme.kind === PaginationKind.cursorUrl &&
  v1Placements.request.test(toPagePlacement(scheme.requestProperties)) &&
  v1Placements.response.test(toPagePlacement(scheme.responseProperties));

/**
 * A `cursor_url` page's navigation: the field holding the next page's URL.
 *
 * @param scheme - a `cursor_url` scheme.
 * @param toName - names one wire segment as an exported Go field.
 * @returns the navigation, or `null` when the scheme has no URL field.
 */
export const toCursorUrlNavigation = (
  scheme: IPaginationSchemeModel,
  toName: (wireName: string) => string,
): IGoCursorUrlNavigation | null => {
  const urlField = findPagePurpose(scheme.responseProperties, 'cursor_url_field');
  return urlField === undefined
    ? null
    : {
        kind: PaginationKind.cursorUrl,
        value: toPageValue(urlField, toName),
        isLinkHeader: isLinkHeaderUrl(urlField),
      };
};

/**
 * The lines that read the `rel="next"` target of the `Link` header into `rawURL`: each link split
 * at its first `;`, its parameters matched case-insensitively with the quotes optional, as
 * TypeScript reads it (PG-1, UNCONFIRMED, U-28).
 *
 * @param value - the Go expression of the header's value.
 * @returns the lines, tab-indented.
 */
const toLinkNextUrlLines = (value: string): string[] => [
  '\trawURL := ""',
  `\tfor _, link := range strings.Split(${value}, ",") {`,
  '\t\ttarget, params, _ := strings.Cut(link, ";")',
  '\t\tfor _, param := range strings.Split(params, ";") {',
  '\t\t\tname, relation, _ := strings.Cut(strings.TrimSpace(param), "=")',
  '\t\t\tif strings.EqualFold(name, "rel") && strings.EqualFold(strings.Trim(relation, `"`), "next") {',
  '\t\t\t\trawURL = strings.Trim(strings.TrimSpace(target), "<>")',
  '\t\t\t}',
  '\t\t}',
  '\t}',
];

/**
 * The lines that put the next URL's query on the cloned request: a field's query pairs each
 * applied onto the request's, the path kept (SG:pagination.go:56-65@16d4fcb9); the `Link` header's
 * whole query replacing the request's, as TypeScript requests the URL (PG-1, UNCONFIRMED, U-28).
 *
 * @param isLinkHeader - whether the URL is the `Link` header's.
 * @returns the lines, tab-indented.
 */
const toUrlQueryLines = (isLinkHeader: boolean): string[] =>
  isLinkHeader
    ? ['\tcfg.Request.URL.RawQuery = parsedURL.RawQuery']
    : [
        '\tfor key, values := range parsedURL.Query() {',
        '\t\terr = cfg.Apply(option.WithQuery(key, values[0]))',
        '\t\tif err != nil {',
        '\t\t\treturn nil, err',
        '\t\t}',
        '\t}',
      ];

/**
 * A `cursor_url` page's `GetNextPage` lines before its request (SG:pagination.go:44-65@16d4fcb9):
 * stop on an empty page, on a present, false `has_next_page` when the scheme has one (no pin shows
 * it on this kind: A's and L's stop composed, A:52@80df704, L:46@008aeaf, UNCONFIRMED), and on an
 * empty URL; then parse the URL and put its query on a clone of the request, the path kept
 * (`toUrlQueryLines`). Seen on v2; on v1 the same lines are UNCONFIRMED (PG-7, U-29). A `Link`
 * header's URL is its `rel="next"` target (`toLinkNextUrlLines`), UNCONFIRMED on both (PG-1, U-28).
 *
 * @param page - the page.
 * @param navigation - its URL field.
 * @param surface - the surface written.
 * @returns the lines, tab-indented.
 */
export const toCursorUrlNextPageLines = (
  page: IGoPageScheme,
  navigation: IGoCursorUrlNavigation,
  surface: GoSurface,
): string[] => [
  ...toEmptyPageStopLines(page.itemsFieldName),
  ...(page.hasNextFieldName === null ? [] : toHasNextStopLines(page.hasNextFieldName, surface)),
  ...(navigation.isLinkHeader
    ? toLinkNextUrlLines(navigation.value)
    : [`\trawURL := ${navigation.value}`]),
  '\tif len(rawURL) == 0 {',
  '\t\treturn nil, nil',
  '\t}',
  '',
  '\tcfg := r.cfg.Clone(r.cfg.Context)',
  '',
  '\tparsedURL, err := url.Parse(rawURL)',
  '\tif err != nil {',
  '\t\treturn nil, err',
  '\t}',
  ...toUrlQueryLines(navigation.isLinkHeader),
];
