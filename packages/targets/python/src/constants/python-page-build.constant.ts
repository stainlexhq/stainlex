import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonPageHeaderField } from '../interfaces/i-python-page-header-field.js';
import type { IPythonPageScheme } from '../interfaces/i-python-page-scheme.js';
import { pythonImports } from './python-imports.constant.js';

/** The header whose `rel="next"` target a `cursor_url` page follows (F13 contract 3). */
const linkHeaderName = 'link';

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
 * Whether a page needs a `build` classmethod: a field read from a response header.
 *
 * @param scheme - the scheme.
 * @returns whether to write `build`.
 */
export function hasPageBuild(scheme: IPythonPageScheme): boolean {
  return scheme.headerFields.length > 0;
}

/**
 * The value `build` sets a header field to: the `Link` header's `rel="next"` target through
 * httpx's own `Link` parser (UNCONFIRMED, PG-1: no Python pin reads `Link`), else the header as
 * sent (`TP src/modern_treasury/pagination.py:50@2ea32535`).
 */
function toHeaderValue({ headerName }: IPythonPageHeaderField): string {
  return isLinkHeader(headerName)
    ? 'response.links.get("next", {}).get("url")'
    : `response.headers.get(${JSON.stringify(headerName)})`;
}

/**
 * Writes a page's `build` classmethod, which the base client calls in place of validation: the body
 * when it is a mapping, else the body as the items, with each header field laid over it
 * (`TP src/modern_treasury/pagination.py:43-52@2ea32535`; `GP src/gcore/pagination.py:400-406@a64efa11`).
 *
 * @param scheme - the scheme: its items field and its header fields.
 * @returns the method's lines as lines of a class body, and their imports.
 */
export function renderPageBuild(scheme: IPythonPageScheme): IPythonCodeBlock {
  const body = `cast(Mapping[str, Any], data) if is_mapping(data) else {${JSON.stringify(scheme.itemsName)}: data}`;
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
        (field) => `                ${JSON.stringify(field.memberName)}: ${toHeaderValue(field)},`,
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
    ],
  };
}
