import { type IJsonObject, isJsonObject, type JsonValue } from '@stainlex/config';

/**
 * Reads one setting of a parsed file.
 *
 * @param document - the file's root.
 * @param path - mapping keys from the root.
 * @returns the setting, or `undefined` when it is not there.
 */
export function readSetting(document: IJsonObject, path: readonly string[]): JsonValue | undefined {
  let node: JsonValue | undefined = document;
  for (const key of path) {
    node = isJsonObject(node) && Object.hasOwn(node, key) ? node[key] : undefined;
  }
  return node;
}

/**
 * Builds the file with one setting changed or taken out; the file itself stays as it is.
 *
 * @param document - the file's root.
 * @param path - mapping keys from the root.
 * @param value - the new value; `undefined` takes the setting out.
 * @returns the new root; the same content when the setting is not there.
 */
export function replaceSetting(
  document: IJsonObject,
  path: readonly string[],
  value: JsonValue | undefined,
): IJsonObject {
  const [key, ...rest] = path;
  if (key === undefined || !Object.hasOwn(document, key)) {
    return document;
  }
  const child = document[key];
  const nested = isJsonObject(child) ? replaceSetting(child, rest, value) : child;
  const replacement = rest.length === 0 ? value : nested;
  return Object.fromEntries(
    Object.entries(document).flatMap(([name, setting]): Array<[string, JsonValue]> => {
      if (name !== key) {
        return [[name, setting]];
      }
      return replacement === undefined ? [] : [[name, replacement]];
    }),
  );
}
