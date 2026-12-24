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
 * The lines that read the `rel="next"` target of the `Link` header into `rawURL`, as TypeScript's
 * `readNextLink` does (page-field.service.ts:85-95): a value that does not open with `<` is the URL
 * itself; otherwise each link is a target inside `<...>` and its parameters up to the next `<`, so
 * a comma in a target is part of it, and the first link with a parameter `rel=` whose value, its
 * quote optional, holds `next` as a whole token of its space-separated list wins, matched
 * case-insensitively (RFC 8288 §3.3): `rel="next"`, `rel=next` and `rel="prev next"` are next,
 * `rel=nextfoo` is not (PG-1, UNCONFIRMED, U-28).
 *
 * @param value - the Go expression of the header's value.
 * @returns the lines, tab-indented.
 */
const toLinkNextUrlLines = (value: string): string[] => [
  `\trawURL := ${value}`,
  '\tif strings.HasPrefix(strings.TrimSpace(rawURL), "<") {',
  '\t\tlinks := rawURL',
  '\t\trawURL = ""',
  '\t\tfor isNext := false; !isNext; {',
  '\t\t\t_, link, isLink := strings.Cut(links, "<")',
  '\t\t\tif !isLink {',
  '\t\t\t\tbreak',
  '\t\t\t}',
  '\t\t\ttarget, rest, _ := strings.Cut(link, ">")',
  '\t\t\tattrs, _, _ := strings.Cut(rest, "<")',
  '\t\t\tlinks = rest',
  '\t\t\tfor _, attr := range strings.Split(strings.ToLower(attrs), ";")[1:] {',
  '\t\t\t\trelations, isRel := strings.CutPrefix(strings.Trim(attr, " \\t,"), "rel=")',
  '\t\t\t\tfor _, relation := range strings.Fields(strings.Trim(relations, `"`)) {',
  '\t\t\t\t\tif isRel && relation == "next" {',
  '\t\t\t\t\t\trawURL, isNext = target, true',
  '\t\t\t\t\t}',
  '\t\t\t\t}',
  '\t\t\t}',
  '\t\t}',
  '\t}',
];

/**
 * A `cursor_url` page's `GetNextPage` lines before its request (SG:pagination.go:44-65@16d4fcb9):
 * stop on an empty page, on a present, false `has_next_page` when the scheme has one (no pin shows
 * it on this kind: A's and L's stop composed, A:52@80df704, L:46@008aeaf, UNCONFIRMED, U-46), and on an
 * empty URL; then parse the URL and apply each of its query pairs on a clone of the request, so
 * the request's path is kept and each key the URL names replaces the request's. A URL with no query
 * pair (a cursor in its path) stops, rather than sending the same request again (SG applies its
 * pairs with no such stop, so the stop is UNCONFIRMED, ruling R43, review r1 m-2). Seen on v2; on v1
 * the same lines are UNCONFIRMED (PG-7, U-29). A `Link` header's URL is its `rel="next"` target
 * (`toLinkNextUrlLines`), UNCONFIRMED on both (PG-1, U-28), its query merged as the field's is, as
 * the pinned Python base client merges a next URL's query over the call's
 * (anthropic-sdk-python `_base_client.py:200-216@40155da`).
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
  ...(page.hasNextFieldName === null
    ? []
    : toHasNextStopLines(page.hasNextFieldName, surface, true)),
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
  '\tnextQuery := parsedURL.Query()',
  '\tif len(nextQuery) == 0 {',
  '\t\treturn nil, nil',
  '\t}',
  '\tfor key, values := range nextQuery {',
  '\t\terr = cfg.Apply(option.WithQuery(key, values[0]))',
  '\t\tif err != nil {',
  '\t\t\treturn nil, err',
  '\t\t}',
  '\t}',
];
