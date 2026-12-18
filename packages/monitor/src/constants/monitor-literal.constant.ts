/**
 * The user info of an absolute URL, `scheme://user:password@`: group 1 is the scheme with `://`, group 2 the user
 * and group 3 the password, absent when there is no `:`.
 */
export const urlUserInfoPattern = /^([a-z][a-z0-9+.-]*:\/\/)([^:/@?#]*)(?::([^@/?#]*))?@/i;

/** The scheme and authority of an absolute URL, `scheme://user:password@host:port`, up to the path. */
export const urlAuthorityPattern = /^[a-z][a-z0-9+.-]*:\/\/[^/]*/i;

/**
 * A string literal in script source: group 1 is the text of a single-quoted one, group 2 of a double-quoted one and
 * group 3 of a backtick template literal, `${…}` parts included.
 */
export const scriptLiteralPattern =
  /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;

/**
 * A `${…}` part of a template literal's text, captured, so splitting the text on it gives the literal chunks at the
 * even indexes and the parts at the odd ones.
 */
export const scriptInterpolationPattern = /(\$\{[^}]*\})/;

/**
 * A text body that is form-encoded, `name=value&name=value`: each name a run of URL-safe characters, each value
 * anything up to the next `&`. Such a body is rewritten pair by pair, each value named by its key (final review B-C1).
 */
export const formBodyPattern = /^[\w.~%+[\]-]+=[^&]*(?:&[\w.~%+[\]-]+=[^&]*)*$/u;

/** The media type that marks a text body as form-encoded whatever its shape. */
export const formContentType = 'application/x-www-form-urlencoded';

/**
 * The one form a secret reference takes: exactly one `{{env.NAME}}`; group 1 is the variable name. A check's Slack
 * webhook and every secret-bearing value of `monitors/config.yml` (M17 appendix §B) are written this way.
 */
export const envReferencePattern = /^\{\{env\.([A-Za-z_][A-Za-z0-9_]*)\}\}$/;

/**
 * A value that is exactly one `{{name}}` or `{{env.NAME}}` template. The Runscope importer uses it to keep a templated
 * `equal_number` value as written, graded with changes; the runner gives it no special meaning.
 */
export const wholeTemplatePattern = /^\{\{\s*(?:env\.)?[A-Za-z_][A-Za-z0-9_]*\s*\}\}$/;
