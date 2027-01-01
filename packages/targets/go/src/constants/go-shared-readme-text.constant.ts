import { ReadmeSectionKind } from '@stainlex/writer-kit';

/** The sentence of Timeouts that says a request has no default timeout, as the template writes it. */
export const goNoDefaultTimeoutSentence =
  'Requests do not time out by default; use context to configure a timeout for a request lifecycle.';

/**
 * The lines of the Go README sections whose text is the same on both surfaces, as the template writes
 * them, with `{{package}}` for the root package and `{{importPath}}` for the module path. A code block
 * that calls one of the SDK's own methods is not here: `GoReadmeExampleService` writes it from the
 * `readme.example_requests` slot, after the sentence `goReadmeExampleSections` names. The prose that
 * introduces it stays without one, as O's Pagination keeps its prose where it has no paged method
 * (`O README.md:158-165@f279718`).
 * The feedback paragraph of `versioning` is the writer's (`GoReadmeService`), because it names the
 * repository.
 */
export const goSharedReadmeText: Readonly<Partial<Record<ReadmeSectionKind, readonly string[]>>> = {
  /** K README.md:168-200@4b86a0d, O README.md@f279718 */
  [ReadmeSectionKind.pagination]: [
    '### Pagination',
    '',
    'This library provides some conveniences for working with paginated list endpoints.',
    '',
    'You can use `.ListAutoPaging()` methods to iterate through items across all pages.',
    '',
    'Or you can use simple `.List()` methods to fetch a single page and receive a standard response object',
    'with additional helper methods like `.GetNextPage()`.',
  ],
  /** K README.md:202-224@4b86a0d, O README.md@f279718 */
  [ReadmeSectionKind.errors]: [
    '### Errors',
    '',
    'When the API returns a non-success status code, we return an error with type',
    '`*{{package}}.Error`. This contains the `StatusCode`, `*http.Request`, and',
    '`*http.Response` values of the request, as well as the JSON of the error body',
    '(much like other response objects in the SDK).',
    '',
    'To handle errors, we recommend that you use the `errors.As` pattern.',
    '',
    'When other errors occur, they are returned unwrapped; for example,',
    'if HTTP transport fails, you might receive `*url.Error` wrapping `*net.OpError`.',
  ],
  /** K README.md:226-243@4b86a0d, O README.md@f279718 */
  [ReadmeSectionKind.timeouts]: [
    '### Timeouts',
    '',
    goNoDefaultTimeoutSentence,
    '',
    'Note that if a request is [retried](#retries), the context timeout does not start over.',
    'To set a per-retry timeout, use `option.WithRequestTimeout()`.',
  ],
  /** K README.md:258-278@4b86a0d, O README.md@f279718 */
  [ReadmeSectionKind.retries]: [
    '### Retries',
    '',
    'Certain errors will be automatically retried 2 times by default, with a short exponential backoff.',
    'We retry by default all connection errors, 408 Request Timeout, 409 Conflict, 429 Rate Limit,',
    'and >=500 Internal errors.',
    '',
    'You can use the `WithMaxRetries` option to configure or disable this.',
  ],
  /** K README.md:280-300@4b86a0d, O README.md@f279718 */
  [ReadmeSectionKind.rawResponses]: [
    '### Accessing raw response data (e.g. response headers)',
    '',
    'You can access the raw HTTP response data by using the `option.WithResponseInto()` request option. This is useful when',
    'you need to examine response headers, status codes, or other details.',
  ],
  /** K README.md:351-386@4b86a0d, O README.md@f279718 */
  [ReadmeSectionKind.middleware]: [
    '### Middleware',
    '',
    'We provide `option.WithMiddleware` which applies the given',
    'middleware to requests.',
    '',
    '```go',
    'func Logger(req *http.Request, next option.MiddlewareNext) (res *http.Response, err error) {',
    '\t// Before the request',
    '\tstart := time.Now()',
    '\tLogReq(req)',
    '',
    '\t// Forward the request to the next handler',
    '\tres, err = next(req)',
    '',
    '\t// Handle stuff after the request',
    '\tend := time.Now()',
    '\tLogRes(res, err, start - end)',
    '',
    '    return res, err',
    '}',
    '',
    'client := {{package}}.NewClient(',
    '\toption.WithMiddleware(Logger),',
    ')',
    '```',
    '',
    'When multiple middlewares are provided as variadic arguments, the middlewares',
    'are applied left to right. If `option.WithMiddleware` is given',
    'multiple times, for example first in the client then the method, the',
    'middleware in the client will run first and the middleware given in the method',
    'will run next.',
    '',
    'You may also replace the default `http.Client` with',
    '`option.WithHTTPClient(client)`. Only one http client is',
    'accepted (this overwrites any previous client) and receives requests after any',
    'middleware has been applied.',
  ],
  /** L README.md:446-448@0.116.0, K README.md:399-401@4b86a0d, H README.md:515-517@8dd4897 */
  [ReadmeSectionKind.contributing]: [
    '## Contributing',
    '',
    'See [the contributing documentation](./CONTRIBUTING.md).',
  ],
  /** K README.md:388-397@4b86a0d, O README.md@f279718 */
  [ReadmeSectionKind.versioning]: [
    '## Semantic versioning',
    '',
    'This package generally follows [SemVer](https://semver.org/spec/v2.0.0.html) conventions, though certain backwards-incompatible changes may be released as minor versions:',
    '',
    '1. Changes to library internals which are technically public but not intended or documented for external use. _(Please open a GitHub issue to let us know if you are relying on such internals.)_',
    '2. Changes that we do not expect to impact the vast majority of users in practice.',
    '',
    'We take backwards-compatibility seriously and work hard to ensure you can rely on a smooth upgrade experience.',
  ],
};

/**
 * What the Middleware section adds for an API with client credentials (F18 contract 7): a credential that a
 * middleware sets on every request would replace the token request's own, and go to the token host.
 */
export const goTokenMiddlewareWarning =
  'The middleware also sees the request for an OAuth2 token, which may go to another host: compare\n`req.URL.Host` before adding a credential.';
