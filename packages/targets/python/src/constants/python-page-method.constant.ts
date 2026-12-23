import { ParameterLocation } from '@stainlex/sdk-model';

import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonImport } from '../interfaces/i-python-import.js';
import type { IPythonPageField } from '../interfaces/i-python-page-field.js';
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
 * Reads a page field into a local variable: `<variable> = self.<field>` for a field of the page; for
 * a field nested in a holder, `None` unless every level is present, each checked with
 * `is not None` (`CP src/cloudflare/pagination.py:56-60,156-159,210-214@528eb8e8`;
 * `GP src/gcore/pagination.py:521-524@a64efa11`).
 *
 * @param variable - the local variable's name.
 * @param field - the field, by its member path.
 * @returns the lines, unindented.
 */
export function toPageFieldRead(variable: string, { memberPath }: IPythonPageField): string[] {
  const toAccess = (depth: number): string => `self.${memberPath.slice(0, depth).join('.')}`;
  if (memberPath.length === 1) {
    return [`${variable} = ${toAccess(1)}`];
  }
  return [
    `${variable} = None`,
    ...memberPath.map(
      (_member, index) => `${'    '.repeat(index)}if ${toAccess(index + 1)} is not None:`,
    ),
    `${'    '.repeat(memberPath.length)}${variable} = ${toAccess(memberPath.length)}`,
  ];
}

/**
 * The name a page field is read into: its own last member name, as the pages name it
 * (`cursor = self.result_info.cursor`, `CP :159`).
 *
 * @param field - the field.
 * @returns the name.
 */
export function toPageFieldVariable({ memberPath }: IPythonPageField): string {
  return memberPath[memberPath.length - 1] ?? '';
}

/**
 * The `PageInfo` that requests a page with a value: in the query, or in the JSON body, which the
 * base client's `PageInfo` takes (`O _base_client.py:106-143@b90fe1f`), as MP, LP and ZP send a
 * next cursor (`MP src/metronome/pagination.py:97@baf83a03`;
 * `LP src/llama_cloud/pagination.py:319@a1c45653`; `ZP src/zeroentropy/pagination.py:39@af5259da`).
 *
 * @param scheme - the scheme, whose parameter location picks `params` or `json`.
 * @param paramName - the request parameter the value is sent as, spelled as on the wire.
 * @param value - the Python expression of the value.
 * @returns the call.
 */
export function toPageInfoCall(
  scheme: IPythonPageScheme,
  paramName: string,
  value: string,
): string {
  const argument = scheme.paramLocation === ParameterLocation.body ? 'json' : 'params';
  return `PageInfo(${argument}={${JSON.stringify(paramName)}: ${value}})`;
}

/**
 * Reads a value the request was sent with, by the arguments of `.get`: from the query
 * (`A pagination.py:35-47@40155da`), or, sent in the body, from the JSON body when it is a mapping
 * (UNCONFIRMED, PG-4, U-25: no pin reads a body cursor back; by analogy with `PageInfo(json=...)`).
 *
 * @param scheme - the scheme, whose parameter location picks the query or the body.
 * @param getArguments - the arguments of `.get`, such as `"before_id"`.
 * @returns the Python expression, which needs `is_mapping` for a body.
 */
export function toRequestValueRead(scheme: IPythonPageScheme, getArguments: string): string {
  return scheme.paramLocation === ParameterLocation.body
    ? `is_mapping(self._options.json_data) and self._options.json_data.get(${getArguments})`
    : `self._options.params.get(${getArguments})`;
}

/**
 * The imports {@link toRequestValueRead} needs: `is_mapping` for a body.
 *
 * @param scheme - the scheme.
 * @returns the imports.
 */
export function listRequestValueImports(scheme: IPythonPageScheme): IPythonImport[] {
  return scheme.paramLocation === ParameterLocation.body ? [pythonImports.isMapping] : [];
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
