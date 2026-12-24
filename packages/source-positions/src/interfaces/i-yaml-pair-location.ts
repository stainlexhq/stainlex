import type { Pair, YAMLMap } from 'yaml';

/**
 * A mapping entry found by key path: the mapping that holds it and the entry itself.
 */
export interface IYamlPairLocation {
  /** The mapping that holds the entry. */
  map: YAMLMap;
  /** The entry, its key (with the comment above it) and its value. */
  pair: Pair;
}
