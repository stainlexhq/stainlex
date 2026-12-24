import { GoSurface } from '../enums/go-surface.enum.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';

/**
 * The stop on an empty page, which opens most `GetNextPage` bodies (A:pagination.go:48-50@80df704;
 * L:pagination.go:42-44@008aeaf).
 *
 * @param itemsFieldName - the Go field of the items.
 * @returns the lines, tab-indented.
 */
export const toEmptyPageStopLines = (itemsFieldName: string): string[] => [
  `\tif len(r.${itemsFieldName}) == 0 {`,
  '\t\treturn nil, nil',
  '\t}',
];

/**
 * The stop on a present, false `has_next_page`, after a blank line when other lines of the body
 * precede it (gofmt drops one at the top of a body). Each surface tests presence through its own
 * metadata: v2 `r.JSON.<Field>.Valid()` (A:pagination.go:52@80df704;
 * OG:pagination.go:132@a157b3db), v1 `!r.JSON.<Field>.IsMissing()` (L:pagination.go:46@008aeaf).
 *
 * @param hasNextFieldName - the Go field of `has_next_page`.
 * @param surface - the surface written.
 * @param isAfterLines - whether lines of the body precede the stop.
 * @returns the lines, tab-indented.
 */
export const toHasNextStopLines = (
  hasNextFieldName: string,
  surface: GoSurface,
  isAfterLines: boolean,
): string[] => {
  const isPresent =
    surface === GoSurface.v2
      ? `r.JSON.${hasNextFieldName}.Valid()`
      : `!r.JSON.${hasNextFieldName}.IsMissing()`;
  return [
    ...(isAfterLines ? [''] : []),
    `\tif ${isPresent} && r.${hasNextFieldName} == false {`,
    '\t\treturn nil, nil',
    '\t}',
  ];
};

/**
 * The lines that send a value as a parameter of the cloned request and return its error: a query
 * parameter (A:pagination.go:62-65@80df704; L:pagination.go:57-60@008aeaf), or with `WithJSONSet` a
 * field of the JSON body (SL:pagination.go:739-744@ae48daa2).
 *
 * @param paramName - the wire name of the parameter.
 * @param value - the Go expression sent.
 * @param indent - the indent of each line.
 * @param optionName - the `option` function that sets it, `WithQuery` by default.
 * @returns the lines.
 */
export const toApplyCursorLines = (
  paramName: string,
  value: string,
  indent: string,
  optionName = 'WithQuery',
): string[] =>
  [
    `err = cfg.Apply(option.${optionName}(${toGoStringLiteral(paramName)}, ${value}))`,
    'if err != nil {',
    '\treturn nil, err',
    '}',
  ].map((line) => `${indent}${line}`);

/**
 * An auto-pager's `Next` body, the same on both surfaces: it stops on a missing or empty page and
 * fetches the next page past the last item (A:pagination.go:110-127@80df704; L:94-111@008aeaf).
 * Under `continue_on_empty_items` it loops over empty pages until one holds items or none is left
 * (MG:91-115@92cc7230, v2; TG:82-102@d2cad611, v1; the key UNCONFIRMED, PG-3, U-34).
 *
 * @param items - the Go path of the items from the page, for example `Data`.
 * @param continuesOnEmptyItems - whether the page keeps paging past an empty page.
 * @returns the lines, tab-indented, between `Next`'s braces.
 */
export const toAutoPagerNextLines = (items: string, continuesOnEmptyItems: boolean): string[] => {
  const fetchLines = (condition: string): string[] => [
    '\t\tr.idx = 0',
    '\t\tr.page, r.err = r.page.GetNextPage()',
    `\t\tif ${condition} {`,
    '\t\t\treturn false',
    '\t\t}',
  ];
  const openingLines = continuesOnEmptyItems
    ? [
        '\tif r.page == nil {',
        '\t\treturn false',
        '\t}',
        `\tif r.idx >= len(r.page.${items}) {`,
        ...fetchLines('r.err != nil || r.page == nil'),
        '\t}',
        '\t// if the API returned empty data then keep iterating',
        '\t// until we either get more data or there are no more pages',
        '\t// to fetch',
        `\tfor len(r.page.${items}) == 0 {`,
        ...fetchLines('r.err != nil || r.page == nil'),
        '\t}',
      ]
    : [
        `\tif r.page == nil || len(r.page.${items}) == 0 {`,
        '\t\treturn false',
        '\t}',
        `\tif r.idx >= len(r.page.${items}) {`,
        ...fetchLines(`r.err != nil || r.page == nil || len(r.page.${items}) == 0`),
        '\t}',
      ];
  return [
    ...openingLines,
    `\tr.cur = r.page.${items}[r.idx]`,
    '\tr.run += 1',
    '\tr.idx += 1',
    '\treturn true',
  ];
};
