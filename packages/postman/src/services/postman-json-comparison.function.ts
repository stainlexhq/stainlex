import type { JsonValue } from '@stainlex/config';

/** A JSON value as a typed Postman object holds it: an interface instance, a list or a leaf. */
type TJsonNode = JsonValue | object | undefined;

/**
 * Tells whether sending `value` would change nothing in `remote`: every field `value` sets holds the same value in
 * `remote`, lists have the same length and order, and a field `value` leaves unset (or `undefined`) is ignored.
 *
 * It is push's change test (design 2, §6): the Postman API adds its own fields to what it returns (a `uid` on each
 * item, `updatedAt` on `info`), and those must not read as a change.
 *
 * @param value - what push would send: the merged collection, or one merged request.
 * @param remote - what the Postman API returned for the same element.
 * @returns `true` when `remote` already holds everything `value` sets.
 */
export function isContainedIn(value: TJsonNode, remote: TJsonNode): boolean {
  if (typeof value !== 'object' || value === null) {
    return value === remote;
  }
  if (
    typeof remote !== 'object' ||
    remote === null ||
    Array.isArray(value) !== Array.isArray(remote)
  ) {
    return false;
  }
  // A list is compared as an object of its indexes, after its length.
  const remoteFields = new Map<string, TJsonNode>(Object.entries(remote));
  const isSameLength = !Array.isArray(value) || remoteFields.size === Object.keys(value).length;
  return (
    isSameLength &&
    Object.entries(value).every(
      ([key, field]: [string, TJsonNode]) =>
        field === undefined || isContainedIn(field, remoteFields.get(key)),
    )
  );
}

/**
 * Tells whether two values hold the same JSON: {@link isContainedIn} both ways, so a field set to `undefined` and a
 * field left out are the same.
 *
 * It compares what stainlex owns outright (a request's URL, method, headers, body and auth): a field only the remote
 * holds there, such as a header added by hand, is one push removes, so it is a change.
 *
 * @param value - one value.
 * @param other - the other value.
 * @returns `true` when neither holds a field the other lacks or sets differently.
 */
export function isSameJson(value: TJsonNode, other: TJsonNode): boolean {
  return isContainedIn(value, other) && isContainedIn(other, value);
}

/** The `type` values Postman writes as a key-value entry's default: an auth setting's, a URL variable's, a header's. */
const defaultEntryTypes: ReadonlySet<JsonValue> = new Set(['string', 'any', 'text']);

/**
 * Brings a value to the form the Postman API keeps it in, so two values are compared by what they mean (design 2,
 * §6; fix round 1, and task 1416 against the real API). At every depth:
 *
 * - `undefined`, `null`, an empty object or list, `disabled: false` and an empty `description` are absent;
 * - a `description` object (`{ content, type }`) is its `content`;
 * - a key-value entry's default `type` (`string`, `any`, `text`) is absent;
 * - `url.raw` is absent: Postman derives it from the URL's parts.
 *
 * It is applied to both sides before push's change test, so what Postman normalises on its own is no change, while a
 * change to what stainlex owns (a path, a method, a header, an auth or body value, a description's text) still is.
 *
 * @param value - a JSON value, or a typed Postman object.
 * @param key - the key the value sits under, which some rules read; empty for a list element or the root.
 * @returns the normalised value; `undefined` when nothing is left.
 */
export function toComparableJson(value: TJsonNode, key = ''): JsonValue | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value !== 'object') {
    return toComparableLeaf(value, key);
  }
  if (Array.isArray(value)) {
    const elements = value.map((element: TJsonNode) => toComparableJson(element) ?? null);
    return elements.length === 0 ? undefined : elements;
  }
  return toComparableObject(value, key);
}

/**
 * Normalises an object: a `description` object becomes its `content`; every other field is normalised under its own
 * key, and Postman's defaults are dropped.
 *
 * @param value - the object.
 * @param key - the key it sits under.
 * @returns the normalised object, or the description's text; `undefined` when nothing is left.
 */
function toComparableObject(value: object, key: string): JsonValue | undefined {
  if (key === 'description' && 'content' in value && typeof value.content === 'string') {
    return toComparableLeaf(value.content, key);
  }
  const fields = Object.entries(value).flatMap(([fieldKey, field]: [string, TJsonNode]) => {
    const comparable = isPostmanDefault(key, fieldKey, field)
      ? undefined
      : toComparableJson(field, fieldKey);
    return comparable === undefined ? [] : [[fieldKey, comparable] as const];
  });
  return fields.length === 0 ? undefined : Object.fromEntries(fields);
}

/**
 * Normalises a string, number or boolean.
 *
 * @param value - the leaf.
 * @param key - the key it sits under.
 * @returns the leaf; an empty description as absent.
 */
function toComparableLeaf(value: string | number | boolean, key: string): JsonValue | undefined {
  return key === 'description' && value === '' ? undefined : value;
}

/**
 * Tells whether a field holds what Postman leaves out or derives on its own.
 *
 * @param parentKey - the key of the object holding the field.
 * @param fieldKey - the field's key.
 * @param field - the field's value.
 * @returns `true` for `disabled: false`, a default entry `type`, and `url.raw`.
 */
function isPostmanDefault(parentKey: string, fieldKey: string, field: TJsonNode): boolean {
  const isEnabled = fieldKey === 'disabled' && field === false;
  const isDefaultType =
    fieldKey === 'type' && typeof field === 'string' && defaultEntryTypes.has(field);
  return isEnabled || isDefaultType || (parentKey === 'url' && fieldKey === 'raw');
}
