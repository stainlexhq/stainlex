/** Where `api.md` links a Go package's documentation (`H api.md:1@8dd4897`). */
export const goDocumentationHost = 'https://pkg.go.dev';

/**
 * The page the builtin types and `error` link to, `https://pkg.go.dev/builtin#string`
 * (`H api.md:17@8dd4897`).
 */
export const goBuiltinPage = `${goDocumentationHost}/builtin`;

/**
 * The standard-library types a signature names, each as the form `api.md` writes it: `context.Context`
 * is a link to the package, then to the type (`H api.md:17@8dd4897`); `io.Reader` is one link to the
 * builtin page's `io.Reader` anchor (`H api.md:144@8dd4897`); `http.Response` is plain text
 * (`A api.md:532@80df704`). The anchor of `io.Reader` is H's own, which looks like a slip, and is kept
 * as written.
 */
export const goStandardTypeLinks: ReadonlyMap<string, string> = new Map([
  [
    'context.Context',
    `<a href="${goDocumentationHost}/context">context</a>.<a href="${goDocumentationHost}/context#Context">Context</a>`,
  ],
  ['io.Reader', `<a href="${goBuiltinPage}#io.Reader">io.Reader</a>`],
  ['http.Response', 'http.Response'],
]);

/** The subpackage of the module a name qualified by its package lives in (`K api.md:80@4b86a0d; O api.md:3@f279718`). */
export const goPackagePaths: ReadonlyMap<string, string> = new Map([
  ['shared', '/shared'],
  ['pagination', '/packages/pagination'],
]);

/** One identifier of a Go type expression, after the package that qualifies it, if any. */
export const goTypeIdentifierPattern = /(?<first>[A-Za-z_]\w*)(?:\.(?<second>[A-Za-z_]\w*))?/gu;

/** The identifiers of Go's predeclared types a signature names, which link to the builtin page. */
export const goBuiltinTypeNames: ReadonlySet<string> = new Set([
  'any',
  'bool',
  'error',
  'float64',
  'int64',
  'string',
]);
