import { isScalar } from 'yaml';

/**
 * Gives a mapping's key as the property name plain data has it under: `200` and `"200"` are one name.
 *
 * @param key - the key of a pair, a node or a plain value.
 * @returns the name; `''` for an empty key, as the YAML reader gives it.
 */
export const toKeyText = (key: unknown): string => {
  const value: unknown = isScalar(key) ? key.value : key;
  // A `%YAML 1.1` document holds its merge key as a symbol.
  if (typeof value === 'symbol') {
    return value.description ?? '';
  }
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : '';
};
