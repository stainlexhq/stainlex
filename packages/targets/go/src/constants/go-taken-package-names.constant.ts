import { goKeywords, goPackageNamePattern } from './go-keywords.constant.js';

/**
 * The names a package cannot have in Go source that uses it: the packages the SDK, its tests and its
 * snippets import beside it, the names a snippet declares, the predeclared identifiers generated code
 * uses, and the ones Go gives a meaning of their own. A module path's `internal` element makes the
 * module importable by nobody else, a `main` package is a program, and `vendor` is a dependency folder.
 */
const takenPackageNames: readonly string[] = [
  'base64',
  'bufio',
  'bytes',
  'cmp',
  'context',
  'encoding',
  'errors',
  'fmt',
  'http',
  'httptest',
  'httputil',
  'io',
  'json',
  'log',
  'math',
  'maps',
  'mime',
  'multipart',
  'os',
  'path',
  'rand',
  'reflect',
  'runtime',
  'slices',
  'sort',
  'strconv',
  'strings',
  'sync',
  'testing',
  'textproto',
  'time',
  'unicode',
  'unsafe',
  'url',
  'utf16',
  'utf8',
  'apierror',
  'apiform',
  'apijson',
  'apiquery',
  'constant',
  'gjson',
  'internal',
  'jsonl',
  'option',
  'pagination',
  'param',
  'requestconfig',
  'respjson',
  'shared',
  'sjson',
  'ssestream',
  'client',
  'ctx',
  'err',
  'main',
  'vendor',
  'any',
  'bool',
  'byte',
  'comparable',
  'error',
  'false',
  'float64',
  'int',
  'int64',
  'len',
  'make',
  'new',
  'nil',
  'panic',
  'print',
  'string',
  'true',
];

/**
 * Says whether a guessed Go package name works: Go can declare it, and code that uses the SDK can
 * import it beside everything else.
 *
 * @param packageName - the name.
 * @returns `true` when it is usable.
 */
export function isGoPackageNameUsable(packageName: string): boolean {
  return (
    goPackageNamePattern.test(packageName) &&
    !goKeywords.includes(packageName) &&
    !takenPackageNames.includes(packageName)
  );
}
