import type { IJsonObject, JsonValue } from '@stainlex/config';

/** The auth types whose settings are key-value entries, which Postman stores with `type: "string"`. */
const authTypeKeys: ReadonlySet<string> = new Set([
  'apikey',
  'awsv4',
  'basic',
  'bearer',
  'digest',
  'edgegrid',
  'hawk',
  'oauth1',
  'oauth2',
  'ntlm',
]);

/** The list keys Postman drops when they are empty. */
const droppedEmptyLists: ReadonlySet<string> = new Set(['query', 'variable', 'event']);

/**
 * Tells whether a value is a JSON object, not a list.
 *
 * @param value - a JSON value.
 * @returns `true` for an object.
 */
function isFields(value: JsonValue): value is IJsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Rewrites one stored field the way the real Postman API answers it on `GET` (recorded in task 1416, 2026-12-18), for
 * `JSON.stringify`: a description object becomes its text; empty `query`, `variable`, `event` and `body` are dropped,
 * as are `disabled: false` and a variable's `type: "any"`; a request loses its `name` and gains `url.raw`; auth
 * entries gain `type: "string"`; an example gains `body` and `responseTime` as `null`.
 *
 * @param key - the field's key.
 * @param value - the field's value.
 * @returns the value as Postman answers it; `undefined` drops the field.
 */
export function toPostmanStoredField(key: string, value: JsonValue): JsonValue | undefined {
  if (Array.isArray(value)) {
    return toStoredList(key, value);
  }
  if (!isFields(value)) {
    return isDroppedDefault(key, value) ? undefined : value;
  }
  return key === 'description' && typeof value.content === 'string'
    ? value.content
    : toStoredObject(key, value);
}

/**
 * Tells whether a leaf is a default Postman drops: `disabled: false`, a variable's `type: "any"`.
 *
 * @param key - the field's key.
 * @param value - the leaf.
 * @returns `true` when Postman drops it.
 */
function isDroppedDefault(key: string, value: JsonValue): boolean {
  return (key === 'disabled' && value === false) || (key === 'type' && value === 'any');
}

/**
 * Rewrites a list field.
 *
 * @param key - the field's key.
 * @param value - the list.
 * @returns `undefined` for an empty `query`, `variable` or `event`; an auth type's entries with `type: "string"`.
 */
function toStoredList(key: string, value: readonly JsonValue[]): JsonValue | undefined {
  if (droppedEmptyLists.has(key) && value.length === 0) {
    return undefined;
  }
  return authTypeKeys.has(key)
    ? value.map((entry) => (isFields(entry) ? { type: 'string', ...entry } : entry))
    : value;
}

/**
 * Rewrites an object field.
 *
 * @param key - the field's key.
 * @param value - the object.
 * @returns the object as Postman answers it; `undefined` for an empty `body`.
 */
function toStoredObject(key: string, value: IJsonObject): JsonValue | undefined {
  if (key === 'body' && Object.keys(value).length === 0) {
    return undefined;
  }
  if (key === 'request') {
    const { name: _name, ...request } = value;
    return request;
  }
  if (key === 'url' && value.raw === undefined) {
    return { ...value, raw: toRawUrl(value) };
  }
  if ('originalRequest' in value) {
    return { body: null, responseTime: null, ...value };
  }
  return value;
}

/**
 * Derives `url.raw` from the URL's host and path, as Postman does.
 *
 * @param url - the URL in parts.
 * @returns `<host>/<path>`.
 */
function toRawUrl(url: IJsonObject): string {
  const toText = (part: JsonValue | undefined, separator: string): string => {
    if (typeof part === 'string') {
      return part;
    }
    return Array.isArray(part)
      ? part.filter((segment): segment is string => typeof segment === 'string').join(separator)
      : '';
  };
  return `${toText(url.host, '.')}/${toText(url.path, '/')}`;
}
