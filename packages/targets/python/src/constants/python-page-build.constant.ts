import { PrimitiveKind, type TypeReference, TypeReferenceKind } from '@stainlex/sdk-model';

import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonImport } from '../interfaces/i-python-import.js';
import type { IPythonPageHeaderField } from '../interfaces/i-python-page-header-field.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';
import { pythonImports } from './python-imports.constant.js';

/** The header whose `rel="next"` target a `cursor_url` page follows (F13 contract 3). */
const linkHeaderName = 'link';

/**
 * The helper a header field's text is coerced through, by the field's scalar: a string is set as
 * sent, an integer through `maybe_coerce_integer` (`TP src/modern_treasury/pagination.py:49@2ea32535`),
 * a boolean through `maybe_coerce_boolean` (UNCONFIRMED, U-23). Any other type has no header form.
 */
const headerCoercions: ReadonlyMap<PrimitiveKind, IPythonImport | null> = new Map([
  [PrimitiveKind.string, null],
  [PrimitiveKind.integer, pythonImports.maybeCoerceInteger],
  [PrimitiveKind.boolean, pythonImports.maybeCoerceBoolean],
]);

/**
 * The coercion of a field read from a header.
 *
 * @param type - the field's type.
 * @returns the helper, `null` for a string, or `undefined` for a type no page reads from a header.
 */
export function findHeaderCoercion(type: TypeReference): IPythonImport | null | undefined {
  return type.kind === TypeReferenceKind.primitive
    ? headerCoercions.get(type.primitive)
    : undefined;
}

/**
 * Whether a header is `Link`, whose `rel="next"` target a `cursor_url` page follows.
 *
 * @param headerName - the header, as configured.
 * @returns whether it is `Link`, in any case.
 */
export function isLinkHeader(headerName: string): boolean {
  return headerName.toLowerCase() === linkHeaderName;
}

/**
 * The type variable a page's `build` is typed with, declared once in `pagination.py` before `_T`
 * when any page has a `build` (`TP src/modern_treasury/pagination.py:14@2ea32535`;
 * `GP src/gcore/pagination.py` beside `:400-406@a64efa11`).
 */
export const pageModelTypeVar: IPythonCodeBlock = {
  lines: ['_BaseModelT = TypeVar("_BaseModelT", bound=BaseModel)'],
  imports: [pythonImports.typeVar, pythonImports.baseModel],
};

/**
 * Whether a page needs a `build` classmethod: a response that is the item array itself, or a field
 * read from a response header.
 *
 * @param scheme - the scheme.
 * @returns whether to write `build`.
 */
export function hasPageBuild(scheme: IPythonPageScheme): boolean {
  return scheme.itemsFromWholeBody || scheme.headerFields.length > 0;
}

/**
 * The value `build` sets a header field to: the `Link` header's `rel="next"` target through
 * httpx's own `Link` parser (UNCONFIRMED, PG-1: no Python pin reads `Link`), else the header as
 * sent (`TP src/modern_treasury/pagination.py:50@2ea32535`), through its coercion helper when it is
 * no string (`TP :49`, `maybe_coerce_integer`; `maybe_coerce_boolean` for a boolean is UNCONFIRMED,
 * U-23: TP has none).
 */
function toHeaderValue({ headerName, coercion }: IPythonPageHeaderField): string {
  if (isLinkHeader(headerName)) {
    return 'response.links.get("next", {}).get("url")';
  }
  const value = `response.headers.get(${JSON.stringify(headerName)})`;
  return coercion === null ? value : `${coercion.name}(${value})`;
}

/**
 * Writes a page's `build` classmethod, which the base client calls in place of validation: the body
 * when it is a mapping, else the body as the items, with each header field laid over it
 * (`TP src/modern_treasury/pagination.py:43-52@2ea32535`; `GP src/gcore/pagination.py:400-406@a64efa11`,
 * a top-level-array page with no header field; task 1386).
 *
 * @param scheme - the scheme: its items field and its header fields.
 * @returns the method's lines as lines of a class body, and their imports.
 */
export function renderPageBuild(scheme: IPythonPageScheme): IPythonCodeBlock {
  const body = `cast(Mapping[str, Any], data) if is_mapping(data) else {${JSON.stringify(scheme.itemsWireName)}: data}`;
  return {
    lines: [
      '',
      '    @classmethod',
      '    def build(cls: Type[_BaseModelT], *, response: Response, data: object) -> _BaseModelT:  # noqa: ARG003',
      '        return cls.construct(',
      '            None,',
      '            **{',
      `                **(${body}),`,
      ...scheme.headerFields.map(
        (field) => `                ${JSON.stringify(field.wireName)}: ${toHeaderValue(field)},`,
      ),
      '            },',
      '        )',
    ],
    imports: [
      pythonImports.type,
      pythonImports.mapping,
      pythonImports.any,
      pythonImports.cast,
      pythonImports.httpxResponse,
      pythonImports.isMapping,
      ...scheme.headerFields.flatMap(({ coercion }) => (coercion === null ? [] : [coercion])),
    ],
  };
}
