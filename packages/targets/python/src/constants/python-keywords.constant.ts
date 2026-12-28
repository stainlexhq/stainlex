/**
 * Python 3's reserved keywords (`keyword.kwlist`), which no generated identifier may be: an argument,
 * option or field named after one would not parse.
 */
export const pythonKeywords: readonly string[] = [
  'False',
  'None',
  'True',
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'try',
  'while',
  'with',
  'yield',
];

/**
 * The public members every client class has besides its options and its resources, which a
 * top-level resource's client property would shadow or be shadowed by. The client's private
 * attributes (`_client`, `_version`, `_base_url`, `_custom_headers`, `_platform` and the others of
 * `runtime/src/_base_client.py:321-356`, the private methods of `:358-773,909-1211,1320-1620`, and the
 * written `_environment`, `_select_security`, `_validate_headers` and each scheme's
 * `_<scheme>_auth` helper, `ClientAuthService`) all take a leading underscore; since the helpers are
 * named after the schemes, no fixed list holds them, so the clash check refuses every
 * underscore-prefixed name on the client instead (`clientNameScope`):
 * - from the runtime's `BaseClient` (`runtime/src/_base_client.py:325-326,597-643`): `max_retries`,
 *   `timeout`, `qs`, `custom_auth`, `auth_headers`, `default_headers`, `default_query`,
 *   `user_agent`, `base_url`, `platform_headers`;
 * - from `SyncAPIClient` and `AsyncAPIClient` (`runtime/src/_base_client.py:889-1211,1302-1620`):
 *   `is_closed`, `close`, `request`, `get`, `post`, `patch`, `put`, `delete`, `get_api_list`;
 * - written on the client itself (`ClientCopyService`, `ClientWrapperService`; `O _client.py@b90fe1f`):
 *   `copy`, `with_options`, `with_raw_response`, `with_streaming_response`.
 */
export const clientMemberNames: readonly string[] = [
  'max_retries',
  'timeout',
  'qs',
  'custom_auth',
  'auth_headers',
  'default_headers',
  'default_query',
  'user_agent',
  'base_url',
  'platform_headers',
  'is_closed',
  'close',
  'request',
  'get',
  'post',
  'patch',
  'put',
  'delete',
  'get_api_list',
  'copy',
  'with_options',
  'with_raw_response',
  'with_streaming_response',
];

/**
 * The public members every resource class has besides its methods and sub-resources, which a
 * sub-resource's property or a method of the same name would replace or be replaced by:
 * `with_raw_response` and `with_streaming_response`, written on every resource class
 * (`ResourceWrapperService.renderWrapperProperties`; `O resources/agency.py:24-41@b90fe1f`). The
 * resource base's own members, `_client`, `_get`, `_post`, `_patch`, `_put`, `_delete`,
 * `_get_api_list` and `_sleep` (`runtime/templates/_resource.py:12-41`), and the wrapper classes'
 * `_<resource>` (`ResourceWrapperService.renderWrapperClasses`) take a leading underscore, which the
 * clash check refuses on a resource class as a whole (`resourceClassNameScope`).
 */
export const resourceMemberNames: readonly string[] = [
  'with_raw_response',
  'with_streaming_response',
];

/**
 * The type names a nested type may not take in Python: the keywords spelled like a type, PascalCase,
 * which a class of that name would shadow or fail to declare. Nested type naming (F7) reads them
 * through `ISdkTargetWriter.reservedTypeNames`.
 */
export const reservedTypeNames: readonly string[] = pythonKeywords.filter((keyword) =>
  /^[A-Z]/.test(keyword),
);
