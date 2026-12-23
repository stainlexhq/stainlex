import { ParameterLocation } from '@stainlex/sdk-model';

import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonImport } from '../interfaces/i-python-import.js';
import type { IPythonPageCursor } from '../interfaces/i-python-page-cursor.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';
import { pythonImports } from './python-imports.constant.js';

/**
 * Indents method lines one level; a blank line stays empty.
 *
 * @param lines - the lines.
 * @returns the lines, indented.
 */
export function indentPythonLines(lines: readonly string[]): string[] {
  return lines.map((line) => (line === '' ? '' : `    ${line}`));
}

/**
 * The `PageInfo` that requests a page with a value: in the query, or in the JSON body, which the
 * base client's `PageInfo` takes (`O _base_client.py:106-143@b90fe1f`; no page shows the body form,
 * UNCONFIRMED).
 *
 * @param scheme - the scheme, whose parameter location picks `params` or `json`.
 * @param cursor - the cursor, whose request parameter the value is sent as.
 * @param value - the Python expression of the value.
 * @returns the call.
 */
export function toPageInfoCall(
  scheme: IPythonPageScheme,
  cursor: IPythonPageCursor,
  value: string,
): string {
  const argument = scheme.paramLocation === ParameterLocation.body ? 'json' : 'params';
  return `PageInfo(${argument}={${JSON.stringify(cursor.paramName)}: ${value}})`;
}

/**
 * The `next_page_info` of a page no page follows: a `fake_page`, a list that is not paginated
 * (`L pagination.py:114-120@a345491`), and a page with no next cursor.
 */
export const noNextPageInfoMethod: IPythonCodeBlock = {
  lines: [
    'def next_page_info(self) -> None:',
    '    """A list that is not paginated, so no page follows this one."""',
    '    return None',
  ],
  imports: [],
};

/**
 * A `next_page_info` that may request a next page, returning `Optional[PageInfo]`.
 *
 * @param body - the method body, unindented.
 * @param imports - the imports the body needs beyond `Optional` and `PageInfo`.
 * @returns the method's lines, unindented, and its imports.
 */
export function toNextPageInfoMethod(
  body: readonly string[],
  imports: readonly IPythonImport[],
): IPythonCodeBlock {
  return {
    lines: ['def next_page_info(self) -> Optional[PageInfo]:', ...indentPythonLines(body)],
    imports: [pythonImports.optional, pythonImports.pageInfo, ...imports],
  };
}

/**
 * The name of a `cursor_id` page's item `Protocol`.
 *
 * @param scheme - the scheme, by its class name.
 * @returns the name.
 */
export function toItemProtocolName({ className }: IPythonPageScheme): string {
  return `${className}Item`;
}
