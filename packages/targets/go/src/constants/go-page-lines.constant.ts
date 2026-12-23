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
 * The stop on a present, false `has_next_page`, after a blank line. Each surface tests presence
 * through its own metadata: v2 `r.JSON.<Field>.Valid()` (A:pagination.go:52@80df704;
 * OG:pagination.go:132@a157b3db), v1 `!r.JSON.<Field>.IsMissing()` (L:pagination.go:46@008aeaf).
 *
 * @param hasNextFieldName - the Go field of `has_next_page`.
 * @param surface - the surface written.
 * @returns the lines, tab-indented.
 */
export const toHasNextStopLines = (hasNextFieldName: string, surface: GoSurface): string[] => {
  const isPresent =
    surface === GoSurface.v2
      ? `r.JSON.${hasNextFieldName}.Valid()`
      : `!r.JSON.${hasNextFieldName}.IsMissing()`;
  return [
    '',
    `\tif ${isPresent} && r.${hasNextFieldName} == false {`,
    '\t\treturn nil, nil',
    '\t}',
  ];
};

/**
 * The lines that send a value as a query parameter of the cloned request and return its error
 * (A:pagination.go:62-65@80df704; L:pagination.go:57-60@008aeaf).
 *
 * @param paramName - the wire name of the query parameter.
 * @param value - the Go expression sent.
 * @param indent - the indent of each line.
 * @returns the lines.
 */
export const toApplyQueryLines = (paramName: string, value: string, indent: string): string[] =>
  [
    `err = cfg.Apply(option.WithQuery(${toGoStringLiteral(paramName)}, ${value}))`,
    'if err != nil {',
    '\treturn nil, err',
    '}',
  ].map((line) => `${indent}${line}`);
